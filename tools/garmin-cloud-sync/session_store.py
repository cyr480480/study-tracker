import base64
import contextlib
import io
import json
import os
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from garminconnect import Garmin, GarminConnectAuthenticationError
from collect_health import collect
from publish_health import api


def session_cipher(seed):
    # 密钥仅从 Actions 的初始会话派生。重新授权后旧密文自动失效。
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None,
               info=b'garmin-health-daily/session/v1').derive(seed.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def notify(message):
    print('::error title=佳明采集::' + message)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf8') as output:
            output.write('## 佳明采集提醒\n\n' + message + '\n')


def collect_with_session(day, seed, credentials):
    cipher = session_cipher(seed)
    current = seed
    try:
        sealed = api(credentials, session=True)['sealed']
    except Exception:
        notify('无法读取站点会话，请检查网站连接和后台上传授权。')
        raise
    if sealed:
        try:
            current = cipher.decrypt(sealed.encode()).decode()
            print('Restored encrypted Garmin session')
        except InvalidToken:
            print('Session key changed or snapshot invalid, using configured session')

    def save(value):
        encrypted = cipher.encrypt(value.encode()).decode()
        if not api(credentials, {'sealed': encrypted}, session=True).get('saved'):
            raise RuntimeError('Session save failed')

    try:
        for attempt in range(2):
            client = Garmin(is_cn=True)
            try:
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    if attempt:
                        # 仅在认证被拒时强制刷新一次。正常登录由库提前 15 分钟续期。
                        client.client.loads(current)
                        try:
                            client.client._refresh_di_token()
                        except GarminConnectAuthenticationError as error:
                            status = str(error).split(': ')[-1]
                            if status == '429' or (status.isdigit() and int(status) >= 500):
                                raise ConnectionError('Garmin temporarily unavailable') from None
                            raise
                        current = client.client.dumps()
                        save(current)
                    client.login(current)
                    active = client.client.dumps()
                    if not client.client.di_token or not client.client.di_refresh_token:
                        raise GarminConnectAuthenticationError('Missing session')
                    # 令牌可能轮换，先保存，再读取指标。当天无数据也不丢失续期结果。
                    save(active)
                    try:
                        snapshot = collect(day, None, client=client)
                    finally:
                        latest = client.client.dumps()
                        if latest != active and client.client.di_token and client.client.di_refresh_token:
                            save(latest)
                            active = latest
                print('Garmin session renewed and saved' if json.loads(active) != json.loads(current) or attempt
                      else 'Garmin session verified and saved')
                return snapshot
            except GarminConnectAuthenticationError:
                if attempt:
                    raise
                if client.client.di_refresh_token and client.client.di_token:
                    current = client.client.dumps()
    except GarminConnectAuthenticationError:
        notify('佳明认证失败，自动续期未成功。请重新登录佳明并更新 GARMIN_SESSION 后重试。')
        try:
            api(credentials, {'failure': True}, session=True)
        except Exception:
            notify('无法写入健康页提醒，请检查网站连接和后台上传授权。')
        raise
