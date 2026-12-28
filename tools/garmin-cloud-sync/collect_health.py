"""只提取健康页所用的中国区指标。"""
import datetime as dt
from zoneinfo import ZoneInfo

BEIJING = ZoneInfo("Asia/Shanghai")


def collect(day, tokenstore, *, client=None):
    from garminconnect import Garmin, GarminConnectAuthenticationError

    if client is None:
        client = Garmin(is_cn=True)
        client.login(tokenstore)
    dates = [(day - dt.timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    nights, trend, stats, loads, errors = [], [], [], [], []

    def read(method, *args):
        try:
            return method(*args)
        except GarminConnectAuthenticationError:
            raise
        except Exception:
            errors.append({"tool": method.__name__})
            return None

    primary = next((str(d["deviceId"]) for d in read(client.get_devices) or []
                    if d.get("primaryDevice") and d.get("deviceId")), None)
    recovery = {}
    for date in dates:
        sleep = read(client.get_sleep_data, date) or {}
        s = sleep.get("dailySleepDTO") or {}
        nights.append(dict(date=date, sleep_seconds=s.get("sleepTimeSeconds"),
                           deep_sleep_seconds=s.get("deepSleepSeconds"),
                           light_sleep_seconds=s.get("lightSleepSeconds"),
                           rem_sleep_seconds=s.get("remSleepSeconds"),
                           awake_seconds=s.get("awakeSleepSeconds"),
                           nap_seconds=s.get("napTimeSeconds"),
                           sleep_score=((s.get("sleepScores") or {}).get("overall") or {}).get("value"),
                           avg_overnight_hrv=sleep.get("avgOvernightHrv"),
                           resting_heart_rate_bpm=sleep.get("restingHeartRate")))
        h = (read(client.get_hrv_data, date) or {}).get("hrvSummary") or {}
        trend.append(dict(date=date, last_night_avg_hrv_ms=h.get("lastNightAvg"),
                          weekly_avg_hrv_ms=h.get("weeklyAvg"), status=h.get("status")))
        v = read(client.get_stats, date) or {}
        stats.append(dict(date=date, total_steps=v.get("totalSteps"),
                          resting_heart_rate_bpm=v.get("restingHeartRate"),
                          avg_stress_level=v.get("averageStressLevel"),
                          body_battery_highest=v.get("bodyBatteryHighestValue"),
                          body_battery_lowest=v.get("bodyBatteryLowestValue"),
                          body_battery_current=v.get("bodyBatteryMostRecentValue"),
                          moderate_intensity_minutes=v.get("moderateIntensityMinutes"),
                          vigorous_intensity_minutes=v.get("vigorousIntensityMinutes")))
        status = read(client.get_training_status, date) or {}
        devices = (status.get("mostRecentTrainingStatus") or {}).get("latestTrainingStatusData") or {}
        records = [r for k, r in devices.items() if r and
                   (not primary or str(r.get("deviceId") or k) == primary)]
        device = next((r for r in records if r.get("primaryTrainingDevice")), next(iter(records), {}))
        load = device.get("acuteTrainingLoadDTO") or {}
        acute = load.get("dailyTrainingLoadAcute")
        if acute is None or date == dates[-1]:
            ready = read(client.get_training_readiness, date) or []
            if isinstance(ready, dict):
                ready = [ready]
            latest = max(ready, key=lambda r: r.get("timestampLocal") or r.get("timestamp") or "", default={})
            if acute is None:
                acute = latest.get("acuteLoad")
            if date == dates[-1]:
                minutes = 0 if latest.get("recoveryTimeChangePhrase") == "REACHED_ZERO" else latest.get("recoveryTime")
                if isinstance(minutes, (float, int)) and minutes >= 0:
                    recovery = dict(date=date, remaining_hours=round(minutes / 60, 1))
        loads.append(dict(date=date, acute_load=acute, chronic_load=load.get("dailyTrainingLoadChronic"),
                          load_ratio=load.get("dailyAcuteChronicWorkloadRatio"), acwr_status=load.get("acwrStatus"),
                          training_status_feedback=device.get("trainingStatusFeedbackPhrase")))

    activities = read(client.get_activities_by_date, dates[0], dates[-1])
    result = dict(generated_at=dt.datetime.now(BEIJING).isoformat(), sleep=dict(nights=nights),
                  hrv=dict(trend=trend), daily_stats=stats, training_status=loads,
                  recovery_time=recovery, read_errors=errors)
    if isinstance(activities, list):
        result["activities"] = [dict(start_time=a.get("startTimeLocal"), duration_seconds=a.get("duration"),
                                     distance_meters=a.get("distance")) for a in activities]
    return result
