"""一次性在本地向官方 AnkiWeb 登录换取 hkey（ANKI_SYNC_KEY）与同步节点地址。

运行前需已安装 anki 包：pip install anki
生成的 ANKI_SYNC_KEY 可存入 GitHub Actions Secrets，无需在云端保存 AnkiWeb 明文密码。
"""
import getpass
from pathlib import Path
import tempfile

from anki.collection import Collection


def main():
    email = input("AnkiWeb 邮箱: ").strip()
    password = getpass.getpass("AnkiWeb 密码（输入时不显示）: ")
    if not email or not password:
        raise SystemExit("邮箱和密码不能为空。")
    with tempfile.TemporaryDirectory(prefix="anki-key-") as folder:
        col = Collection(str(Path(folder) / "collection.anki2"))
        try:
            auth = col.sync_login(email, password, None)
        finally:
            col.close()
    print("\n登录成功！请将以下内容写入 GitHub Actions Secrets（切勿提交到仓库）：")
    print("ANKI_SYNC_KEY      =", auth.hkey)
    print("ANKI_SYNC_ENDPOINT =", auth.endpoint or "(留空即可)")


if __name__ == "__main__":
    main()
