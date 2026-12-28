"""现有健康页的摘要字段映射与上传接口。"""
import json, math, os, time
from pathlib import Path
from datetime import datetime, timezone, timedelta
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError

ROOT=Path(__file__).resolve().parent
URL=os.environ.get('HEALTH_SITE_URL','https://your-site.example.com/api/health')
TZ=timezone(timedelta(hours=8))

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

def api(creds,rows=None,*,session=False):
    headers={'OAI-Sites-Authorization':'Bearer '+creds['token'],'X-Health-Key':creds['writer'],'Content-Type':'application/json','Accept':'application/json'}
    data=json.dumps(rows,allow_nan=False).encode() if rows else None
    req=Request(URL+('?session=1' if session else ''),data=data,headers=headers)
    for n in range(3):
        try:
            with build_opener(NoRedirect()).open(req,timeout=35) as r:
                return json.load(r)
        except (URLError,TimeoutError) as exc:
            if n==2 or isinstance(exc,HTTPError) and exc.code<500 and exc.code!=429: raise
            time.sleep(4*(n+1))

def project(snapshot):
    stamp=int(datetime.fromisoformat(snapshot['generated_at']).timestamp()*1000)
    out={}
    def add(day,key,value):
        if not day or not isinstance(value,(float,int)) or isinstance(value,bool) or not math.isfinite(value) or value<0:return
        out.setdefault(day,{'day':day,'collected':stamp})[key]=round(value,2)
    def copy(items,fields):
        for item in items or []:
            for name,src in fields.items():
                add(item.get('date'),name,item.get(src))
    sleep=snapshot.get('sleep',{}).get('nights',[])
    copy(sleep,dict(sleep='sleep_seconds',deep='deep_sleep_seconds',light='light_sleep_seconds',rem='rem_sleep_seconds',awake='awake_seconds',nap='nap_seconds',score='sleep_score',hrv='avg_overnight_hrv',rhr='resting_heart_rate_bpm'))
    hrv=snapshot.get('hrv',{}).get('trend',[])
    copy(hrv,dict(hrv='last_night_avg_hrv_ms',hrvWeek='weekly_avg_hrv_ms'))
    copy(snapshot.get('daily_stats'),dict(steps='total_steps',rhr='resting_heart_rate_bpm',stress='avg_stress_level',high='body_battery_highest',low='body_battery_lowest',battery='body_battery_current',moderate='moderate_intensity_minutes',vigorous='vigorous_intensity_minutes'))
    training=snapshot.get('training_status',[])
    copy(training,dict(acute='acute_load',chronic='chronic_load',ratio='load_ratio'))
    copy([snapshot.get('recovery_time') or {}],dict(recovery='remaining_hours'))
    for items,key,src,allowed in [(hrv,'balance','status','BALANCED UNBALANCED LOW POOR'),(training,'training','training_status_feedback','RECOVERY PRODUCTIVE MAINTAINING DETRAINING PEAKING UNPRODUCTIVE OVERREACHING STRAINED'),(training,'load','acwr_status','LOW OPTIMAL HIGH VERY_HIGH')]:
        for item in items:
            label=str(item.get(src,'')).upper().rstrip('_0123456789')
            if label in allowed.split() and item.get('date') in out:out[item['date']][key]=label
    if 'activities' in snapshot and not any(e.get('tool')=='get_activities_by_date' for e in snapshot.get('read_errors',[])):
        for day in out:
            acts=[a for a in snapshot['activities'] if (a.get('start_time') or '')[:10]==day]
            add(day,'workouts',len(acts))
            add(day,'exercise',sum(a.get('duration_seconds') or 0 for a in acts)/60)
            add(day,'distance',sum(a.get('distance_meters') or 0 for a in acts)/1000)
    return out


