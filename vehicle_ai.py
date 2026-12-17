"""Single-process private inference service. Run one worker per data directory."""
import os
import re
import json
import math
import time
import secrets
import shutil
import threading
import logging
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from urllib.parse import urlsplit
from dotenv import load_dotenv

load_dotenv()
os.environ.setdefault("YOLO_AUTOINSTALL", "false")
os.environ.setdefault("OPENCV_LOG_LEVEL", "SILENT")
import cv2
import httpx
import numpy as np
import torch
from fastapi import FastAPI, UploadFile, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from ultralytics import YOLO
from ultralytics.trackers.byte_tracker import BYTETracker

env = os.environ
defaults = json.loads(Path(__file__).with_name("city.json").read_text())
city_config = {k: env.get(k) or v for k, v in defaults.items()}
root = Path(env.get("VEHICLE_DATA_DIR", "vehicle-data")) / "jobs"
root.mkdir(parents=True, exist_ok=True)
limit = int(env.get("MAX_UPLOAD_MB", 200)) * 1024**2
stride = max(1, int(env.get("YOLO_FRAME_STRIDE", 5)))
confidence = float(env.get("YOLO_CONFIDENCE", ".30"))
classes = {int(k): v for k, v in json.loads(env.get(
    "YOLO_CLASSES", '{"2":"car","3":"motorcycle","5":"bus","7":"truck"}')).items()}
if not classes or not 0 < confidence < 1 or not all(re.fullmatch(r"[\w -]{1,30}", v) for v in classes.values()):
    raise ValueError("Check YOLO_CLASSES and YOLO_CONFIDENCE")
device = env.get("YOLO_DEVICE", "auto")
if device == "auto":
    device = "cuda:0" if torch.cuda.is_available() else "cpu"
torch.set_num_threads(min(4, os.cpu_count() or 1))
cv2.setNumThreads(1)
weights = Path(env.get("YOLO_MODEL_PATH", "vehicle-data/yolov8n.pt"))
model = None
problem = "Model missing. Check YOLO_MODEL_PATH and install trusted weights."
if weights.is_file():
    try:
        model = YOLO(str(weights), task="detect")
        model.to(device)
        if not set(classes).issubset(model.names):
            raise ValueError("Bad class map")
        problem = None
    except Exception:
        model = None
        problem = "Model could not load. Check weights, class IDs and YOLO_DEVICE."
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
prefix = "/vehicle-detection"
pool = ThreadPoolExecutor(max_workers=1)
lock = threading.Lock()
slots = threading.BoundedSemaphore(5)
jobs = {}
streams = {}
stream_lock = threading.Lock()
token = env.get("VEHICLE_API_TOKEN", "")
logger = logging.getLogger("uvicorn.error")


@app.middleware("http")
async def private(request: Request, call_next):
    if not token or not secrets.compare_digest(request.headers.get("x-vehicle-key", ""), token):
        return JSONResponse({"detail":"Forbidden"}, 403)
    if int(request.headers.get("content-length", 0)) > limit + 65536:
        return JSONResponse({"detail":"File too large"}, 413)
    return await call_next(request)


def ready():
    if model is None:
        raise HTTPException(503, problem)


@app.get(prefix + "/status")
def status():
    return dict(city=city_config,loaded=model is not None, error=problem, device=device, classes=classes,
                stride=stride, confidence=confidence, jobs=list(jobs.values()),
                streams=[dict(cameraId=k, status=v["status"]) for k,v in streams.copy().items()])


def counts(labels):
    result = dict.fromkeys(classes.values(), 0)
    result.update(Counter(labels))
    return result


def detect(frame):
    with lock, torch.inference_mode():
        return model.predict(frame, conf=confidence, classes=list(classes), device=device,
                             imgsz=int(env.get("YOLO_IMAGE_SIZE", 640)), verbose=False)[0].boxes.cpu().numpy()


def describe(boxes, ids=None):
    rows = []
    for i, (rect, cls, conf) in enumerate(zip(boxes.xyxy, boxes.cls, boxes.conf)):
        rows.append(dict(box=[round(float(v), 1) for v in rect], label=classes[int(cls)],
                         confidence=round(float(conf), 4), trackId=(ids or {}).get(i)))
    return rows


def draw(frame, rows, path):
    scale = min(1, 1280/frame.shape[1])
    img = cv2.resize(frame, None, fx=scale, fy=scale)
    for r in rows:
        x,y,x2,y2 = [int(n*scale) for n in r["box"]]
        tag = (("#%s " % r["trackId"]) if r["trackId"] else "") + r["label"] + " %.0f%%" % (100*r["confidence"])
        color = (94,237,161) if r["label"]=="car" else (30,194,255)
        cv2.rectangle(img,(x,y),(x2,y2),color,2)
        w = cv2.getTextSize(tag,0,.48,1)[0][0]+8
        x,y = max(0,min(x,img.shape[1]-w)),max(20,y)
        cv2.rectangle(img,(x,y-20),(x+w,y),color,-1)
        cv2.putText(img,tag,(x+4,y-5),0,.48,(22,29,45),1,cv2.LINE_AA)
    if not cv2.imwrite(str(path),img,[cv2.IMWRITE_JPEG_QUALITY,84]):
        raise OSError("Could not save annotation")


def persist(folder, state):
    temp = folder/"state.tmp"
    temp.write_text(json.dumps(state,allow_nan=False),encoding="utf8")
    temp.replace(folder/"state.json")


def process(job, src):
    folder = src.parent
    cap = None
    state = jobs[job]
    try:
        state.update(status="processing")
        cap = cv2.VideoCapture(str(src),cv2.CAP_FFMPEG)
        if not cap.isOpened():
            raise ValueError("Unreadable video or unsupported codec.")
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not math.isfinite(fps) or not 0 < fps <= 1000:
            raise ValueError("Video has no usable frame rate.")
        if cap.get(3)*cap.get(4)>16777216:
            raise ValueError("Video resolution exceeds 16 megapixels.")
        maximum = int(env.get("YOLO_MAX_SAMPLES",12000))
        if total>stride*maximum:
            raise ValueError("Too many frames. Trim the video or increase frame stride.")
        tracker = BYTETracker(SimpleNamespace(track_high_thresh=confidence, track_low_thresh=0.05,
            new_track_thresh=confidence, track_buffer=45, match_thresh=.85, fuse_score=True),
            frame_rate=max(3,round(fps/stride)))
        votes = defaultdict(Counter)
        samples, annotations = [], []
        every = max(1,math.ceil(total/stride/20)) if total>0 else 50
        peak, index = -1,0
        while cap.grab():
            n = index
            index += 1
            if n % stride:
                continue
            if len(samples)>=maximum:
                raise ValueError("Sampling limit exceeded. Trim the video.")
            ok,frame = cap.retrieve()
            if not ok:
                raise ValueError("Could not decode a video frame.")
            boxes = detect(frame)
            ids = {}
            for row in tracker.update(boxes,frame):
                tid,cls,idx = int(row[4]),int(row[6]),int(row[7])
                ids[idx]=tid
                votes[tid][classes[cls]]+=1
            seen = counts(classes[int(c)] for c in boxes.cls)
            item = dict(frame=n,seconds=round(n/fps,3),counts=seen,total=len(boxes))
            if len(samples)%every==0 and len(annotations)<20:
                draw(frame,describe(boxes,ids),folder/f"{n}.jpg")
                annotations.append(n)
            if len(boxes)>peak:
                peak, peak_frame = len(boxes), n
                draw(frame,describe(boxes,ids),folder/"peak.jpg")
            samples.append(item)
            state.update(progress=min(99,int(index*100/total)) if total>0 else None,
                         sampled=len(samples))
        if not samples or (total>0 and index+max(2,total*.05)<total):
            raise ValueError("No complete video could be decoded. Check for a truncated file.")
        if peak_frame not in annotations:
            (folder/"peak.jpg").replace(folder/f"{peak_frame}.jpg")
            annotations.append(peak_frame)
        else:
            (folder/"peak.jpg").unlink(missing_ok=True)
        result = dict(counts=counts(v.most_common(1)[0][0] for v in votes.values()),
                      unique=len(votes),maxVisible=peak,peakFrame=peak_frame,
                      frames=index,fps=fps,stride=stride,samples=samples,annotations=sorted(annotations))
        state = dict(id=job,status="completed",progress=100,result=result)
    except Exception as exc:
        logger.warning("Video job %s failed (%s)", job,type(exc).__name__)
        state = dict(id=job,status="failed",error=str(exc) if type(exc) is ValueError else "Processing failed. Check the video codec, model and available storage.")
    finally:
        if cap is not None:
            cap.release()
        src.unlink(missing_ok=True)
        try:
            persist(folder,state)
        finally:
            jobs.pop(job,None)
            slots.release()


@app.post(prefix+"/video",status_code=202)
def video(file: UploadFile):
    ready()
    ext = Path(file.filename or "").suffix.lower()
    header = file.file.read(16)
    file.file.seek(0)
    valid = {".mp4":header[4:8]==b"ftyp",".mov":header[4:8] in (b"ftyp",b"moov",b"mdat",b"wide"),
             ".avi":header[:4]==b"RIFF" and header[8:12]==b"AVI ", ".mkv":header[:4]==bytes.fromhex("1a45dfa3")}
    if not valid.get(ext):
        raise HTTPException(415,"Invalid or corrupt video. Choose MP4, MOV, AVI or MKV.")
    if not file.size or file.size>limit:
        raise HTTPException(413,"Invalid file size.")
    if not slots.acquire(blocking=False):
        raise HTTPException(429,"Video queue full. Try later.")
    job=uuid4().hex
    folder=root/job
    try:
        folder.mkdir()
        src=folder/("input"+ext)
        with src.open("wb") as dest:
            shutil.copyfileobj(file.file,dest)
        jobs[job]=dict(id=job,status="queued",progress=0,sampled=0)
        pool.submit(process,job,src)
        return dict(id=job,status="queued",progress=0)
    except Exception:
        jobs.pop(job,None)
        slots.release()
        shutil.rmtree(folder,ignore_errors=True)
        raise HTTPException(500,"Cannot store video.")


@app.get(prefix+"/jobs/{job}")
def get_job(job:str):
    if not re.fullmatch("[0-9a-f]{32}",job):
        raise HTTPException(404,"Unknown job.")
    state=jobs.get(job)
    if state is not None:
        return state.copy()
    path=root/job/"state.json"
    if not path.is_file():
        raise HTTPException(404,"Job missing or interrupted. Upload again.")
    return FileResponse(path,media_type="application/json")


@app.get(prefix+"/annotated/{job}")
def annotated(job:str,frame:int=0):
    if not re.fullmatch("[0-9a-f]{32}",job) or frame<0:
        raise HTTPException(404,"Unknown job.")
    path=root/job/f"{frame}.jpg"
    if not path.is_file():
        raise HTTPException(404,"Annotation unavailable.")
    return FileResponse(path,media_type="image/jpeg")


@app.post(prefix+"/frame")
def single(file:UploadFile):
    ready()
    if not file.size or file.size>min(limit,12*1024**2):
        raise HTTPException(413,"Image too large.")
    raw=file.file.read()
    if not raw.startswith((b"\xff\xd8\xff",b"\x89PNG")):
        raise HTTPException(415,"Choose a JPEG or PNG.")
    frame=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
    if frame is None:
        raise HTTPException(400,"Invalid image.")
    rows=describe(detect(frame))
    return dict(boxes=rows,counts=counts(r["label"] for r in rows),total=len(rows))


class Source(BaseModel):
    cameraId:str=Field(pattern=r"^[a-zA-Z0-9-]{1,64}$")
    sourceUrl:str=""


def publish(cid, state, **extra):
    response=httpx.post(env["VEHICLE_CALLBACK_URL"],headers={"x-vehicle-key":token},
        json=dict(cameraId=cid,status=state,**extra),timeout=5,trust_env=False)
    response.raise_for_status()


def stream_worker(source, control):
    cap=None
    cid=source.cameraId
    stop=control["stop"]
    try:
        cap=cv2.VideoCapture(source.sourceUrl,cv2.CAP_FFMPEG,
            [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC,7000,cv2.CAP_PROP_READ_TIMEOUT_MSEC,7000])
        if not cap.isOpened():
            raise RuntimeError()
        last=0
        while not stop.is_set():
            ok,frame=cap.read()
            if not ok:
                raise RuntimeError()
            if time.monotonic()-last>=max(2,float(env.get("CCTV_INTERVAL_SECONDS",5))):
                boxes=detect(frame)
                if stop.is_set():
                    break
                publish(cid,"running",counts=counts(classes[int(c)] for c in boxes.cls))
                control["status"]="running"
                last=time.monotonic()
    except Exception:
        if not stop.is_set():
            control["status"]="failed"
            try:
                publish(cid,"failed")
            except Exception:
                logger.warning("Camera callback unavailable for %s",cid)
    finally:
        if cap is not None:
            cap.release()
        if stop.is_set():
            control["status"]="stopped"


@app.post(prefix+"/stream/start")
def start(source:Source):
    ready()
    if not source.sourceUrl or not env.get("CCTV_STREAM_URLS"):
        raise HTTPException(409,"No live CCTV connected. Requires external CCTV/RTSP setup.")
    if source.sourceUrl not in env["CCTV_STREAM_URLS"].split("|") or urlsplit(source.sourceUrl).scheme not in ("rtsp","http","https"):
        raise HTTPException(403,"Camera URL is not configured on this server.")
    if not env.get("VEHICLE_CALLBACK_URL"):
        raise HTTPException(503,"Configure the vehicle callback URL.")
    with stream_lock:
        previous=streams.get(source.cameraId)
        if previous and previous["thread"].is_alive():
            raise HTTPException(409,"Camera already starting or running.")
        control=dict(stop=threading.Event(),status="starting")
        thread=threading.Thread(target=stream_worker,args=(source,control),daemon=True)
        control["thread"]=thread
        streams[source.cameraId]=control
        thread.start()
    return dict(status="starting")


@app.post(prefix+"/stream/stop")
def stop(source:Source):
    worker=streams.get(source.cameraId)
    if not worker:
        return dict(status="stopped")
    worker["stop"].set()
    worker["thread"].join(15)
    if worker["thread"].is_alive():
        raise HTTPException(409,"Still stopping. Retry shortly.")
    return dict(status="stopped")

