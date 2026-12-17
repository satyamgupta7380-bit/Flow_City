"""Distance-weighted nearest neighbours on illustrative weekday traffic profiles."""
import json, math, sys
# Hourly congestion scores, midnight to 23:00. Synthetic training examples.
profile = [9,7,6,6,7,10,17,33,58,75,71,54,46,48,45,49,60,75,84,73,54,36,23,14]
def estimate(hour):
    samples = sorted((min(abs(hour-i),24-abs(hour-i)),v) for i,v in enumerate(profile))[:3]
    weights = [1/(d+.05)**2 for d,_ in samples]
    return sum(w*v for w,(_,v) in zip(weights,samples))/sum(weights)
def forecast(hour,score):
    return [round(max(0,min(100,estimate((hour+i)%24)+(score-estimate(hour))*math.exp(-i/2)))) for i in range(25)]
if __name__ == '__main__':
    data=json.load(sys.stdin)
    print(json.dumps([forecast(data['hour'],s) for s in data['scores']]))
