"""Local-only negative tests. No outbound camera, SOS or messaging calls."""
import os
import json
import secrets
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from fastapi.testclient import TestClient

key = secrets.token_hex(32)
received = []


class Callback(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.headers["x-vehicle-key"] == key
        received.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(200)
        self.end_headers()


with HTTPServer(("127.0.0.1", 0), Callback) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:1/unreachable"
    os.environ.update(VEHICLE_API_TOKEN=key, YOLO_MODEL_PATH="vehicle-data/missing-test.pt",
                      CCTV_STREAM_URLS=url, VEHICLE_CALLBACK_URL=f"http://127.0.0.1:{server.server_port}/test")
    import vehicle_ai as ai
    with TestClient(ai.app) as client:
        path = "/vehicle-detection/"
        assert client.get(path + "status").status_code == 403
        client.headers["x-vehicle-key"] = key
        assert client.get(path + "status").json()["loaded"] is False
        assert client.post(path + "video", files={"file": ("clip.mp4", b"abc")}).status_code == 503
        ai.model = ai.YOLO("vehicle-data/yolov8n.pt", task="detect")
        ai.problem = None
        data = {"cameraId": "local-test"}
        start = path + "stream/start"
        assert client.post(start, json=data).status_code == 409
        assert client.post(start, json=dict(data, sourceUrl=url+"x")).status_code == 403
        assert client.post(start, json=dict(data, sourceUrl=url)).json()["status"] == "starting"
        worker = ai.streams[data["cameraId"]]
        worker["thread"].join(15)
        assert worker["status"] == "failed" and received == [dict(data, status="failed")]
        assert client.post(path+"stream/stop", json=data).json()["status"] == "stopped"
    server.shutdown()
print("Passed private access, missing model, no camera, unapproved URL, unreachable stream, failure notification and stop.")

