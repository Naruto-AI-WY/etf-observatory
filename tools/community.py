"""Private messages for the loopback ETF server. Run community.py admin to sign in."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import sys
import time
from contextlib import contextmanager
from http import HTTPStatus
from http.cookies import SimpleCookie, CookieError
from threading import BoundedSemaphore
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


BASE = "/live/community"
CHAT_SLOTS = BoundedSemaphore(2)


def db_path():
    custom = os.environ.get("ETF_COMMUNITY_DIR")
    base = Path(custom) if custom else Path(os.environ.get("LOCALAPPDATA") or (Path.home() / ".local" / "share")) / "ETFObservatory" / "private"
    return base / "inbox.sqlite3"


@contextmanager
def database():
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY, owner TEXT NOT NULL, nonce TEXT NOT NULL,
                body TEXT NOT NULL, created INTEGER NOT NULL, reply TEXT,
                replied INTEGER, UNIQUE(owner,nonce))""")
            conn.execute("""CREATE TABLE IF NOT EXISTS credentials (
                digest TEXT PRIMARY KEY, kind TEXT NOT NULL, expires INTEGER NOT NULL)""")
            yield conn
    finally:
        conn.close()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def credential(conn, kind, lifetime):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    conn.execute("DELETE FROM credentials WHERE expires<=?", (now,))
    conn.execute("INSERT INTO credentials VALUES(?,?,?)", (digest(token), kind, now + lifetime))
    return token


def issue_login():
    with database() as conn:
        conn.execute("DELETE FROM credentials WHERE kind='login'")
        return credential(conn, "login", 600)


def cookie_value(handler, key):
    jar = SimpleCookie()
    try:
        jar.load(handler.headers.get("Cookie", ""))
    except CookieError:
        return ""
    return jar[key].value if key in jar and re.fullmatch(r"[A-Za-z0-9_-]{43}", jar[key].value) else ""


def cookie(key, value, age):
    return f"{key}={value}; Path={BASE}; HttpOnly; SameSite=Strict; Max-Age={age}"


class InvalidRequest(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def message_text(data, key, limit):
    value = data.get(key)
    if not isinstance(value, str) or not 0 < len(value.strip()) <= limit:
        raise InvalidRequest(400, f"请输入 1 至 {limit} 个字符。")
    return value.strip()


def model_config():
    url = os.environ.get("ETF_ASSISTANT_URL", "")
    model = os.environ.get("ETF_ASSISTANT_MODEL", "")
    endpoint = urlsplit(url)
    valid = endpoint.scheme == "https" or (endpoint.scheme == "http" and endpoint.hostname in {"localhost", "127.0.0.1", "::1"})
    return (url, model) if valid and endpoint.hostname and model else None


def model_answer(params):
    cfg = model_config()
    if not cfg:
        raise InvalidRequest(503, "本机尚未配置模型服务，可使用站内取数问答。")
    question = message_text(params, "question", 2000)
    context = message_text(params, "context", 10000)
    url, model = cfg
    headers = {"Content-Type":"application/json"}
    if key := os.environ.get("ETF_ASSISTANT_API_KEY"):
        headers["Authorization"] = "Bearer " + key
    messages = [
        {"role":"system","content":"你是 ETF 观察台助手。以页面提供的观测为数据来源，回答时给出基金池、日期、报价时刻和金额单位。缺少的观测请直说，不补造数值或推断具体账户。"},
        {"role":"user","content":"页面观测\n" + context + "\n\n问题\n" + question},
    ]
    body = json.dumps({"model":model, "messages":messages, "stream":False}).encode()
    if not CHAT_SLOTS.acquire(blocking=False):
        raise InvalidRequest(429, "模型正在回答其他问题，请稍后重试。")
    try:
        with urlopen(Request(url, data=body, headers=headers), timeout=35) as response:
            output = json.loads(response.read(400000))
        text = output["choices"][0]["message"]["content"]
        if not isinstance(text, str) or not text.strip():
            raise ValueError("empty answer")
        return {"text":text.strip()[:16000], "model":model}
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        raise InvalidRequest(502, "模型服务暂时无法回答，可重试或切换到站内取数。") from None
    finally:
        CHAT_SLOTS.release()


class CommunityMixin:
    def community_result(self, status, data, cookies=()):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for entry in cookies:
            self.send_header("Set-Cookie", entry)
        self.end_headers()
        self.wfile.write(body)

    def community_get(self):
        if not urlsplit(self.path).path.startswith(BASE + "/"):
            return False
        self.community_request("GET")
        return True

    def do_POST(self):
        if not urlsplit(self.path).path.startswith(BASE + "/"):
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        self.community_request("POST")

    def community_request(self, method):
        try:
            host = self.headers.get("Host", "")
            expected = {f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost", "[::1]")}
            if self.server.server_port == 80:
                expected.update(("127.0.0.1", "localhost", "[::1]"))
            if host not in expected:
                raise InvalidRequest(403, "请通过本机地址打开收件箱。")
            data = {}
            if method == "POST":
                if self.headers.get("Origin") != "http://" + host or self.headers.get_content_type() != "application/json":
                    raise InvalidRequest(403, "请在同一观察台页面提交。")
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 65000:
                    raise InvalidRequest(413, "请求长度不合适。")
                data = json.loads(self.rfile.read(size))
                if not isinstance(data, dict):
                    raise ValueError("invalid object")
            route = urlsplit(self.path).path[len(BASE):]
            cookies = []
            if method == "GET" and route == "/status":
                result = {"inbox":True, "model":(model_config() or (None,None))[1]}
            elif method == "POST" and route == "/ask":
                result = model_answer(data)
            elif method == "GET" and route in ("/messages", "/admin/messages") and not db_path().exists():
                if route == "/admin/messages":
                    raise InvalidRequest(401, "请先使用本机一次性管理码登录。")
                if not cookie_value(self, "etf_visitor"):
                    cookies.append(cookie("etf_visitor", secrets.token_urlsafe(32), 365*86400))
                result = {"items":[]}
            else:
                with database() as conn:
                    result = self.inbox_request(conn, method, route, data, cookies)
            self.community_result(200, result, cookies)
        except InvalidRequest as exc:
            self.community_result(exc.code, {"error":str(exc)})
        except (ValueError, UnicodeError, TypeError):
            self.community_result(400, {"error":"请求内容格式有误。"})
        except (sqlite3.Error, OSError):
            self.community_result(503, {"error":"本机收件箱暂时无法读写。"})

    def inbox_request(self, conn, method, route, data, cookies):
        now = int(time.time())
        admin_token = cookie_value(self, "etf_admin")
        admin = admin_token and conn.execute(
            "SELECT 1 FROM credentials WHERE kind='admin' AND digest=? AND expires>?",
            (digest(admin_token), now)).fetchone()
        owner = cookie_value(self, "etf_visitor")
        if method == "GET" and route in ("/messages", "/admin/messages"):
            if route == "/admin/messages" and not admin:
                raise InvalidRequest(401, "请先使用本机一次性管理码登录。")
            columns = "id,body,created,reply,replied"
            if route == "/admin/messages":
                rows = conn.execute(f"SELECT {columns} FROM messages ORDER BY id DESC").fetchall()
            else:
                if not owner:
                    owner = secrets.token_urlsafe(32)
                    cookies.append(cookie("etf_visitor", owner, 365*86400))
                rows = conn.execute(f"SELECT {columns} FROM messages WHERE owner=? ORDER BY id DESC", (digest(owner),)).fetchall() if owner else []
            return {"items":[dict(row) for row in rows]}
        if method == "POST" and route == "/messages":
            body = message_text(data, "body", 1000)
            nonce = message_text(data, "nonce", 90)
            if not owner:
                raise InvalidRequest(409, "请先刷新我的留言，建立本浏览器的收件箱。")
            conn.execute("INSERT OR IGNORE INTO messages(owner,nonce,body,created) VALUES(?,?,?,?)", (digest(owner),nonce,body,now))
            return {"saved":True}
        if method == "POST" and route == "/admin/login":
            login = message_text(data, "code", 90)
            accepted = conn.execute("DELETE FROM credentials WHERE kind='login' AND digest=? AND expires>?", (digest(login),now)).rowcount
            if accepted != 1:
                raise InvalidRequest(401, "管理码无效或已过期，请在本机重新生成。")
            cookies.append(cookie("etf_admin", credential(conn,"admin",3600), 3600))
            return {"authenticated":True}
        if method == "POST" and route == "/admin/logout":
            conn.execute("DELETE FROM credentials WHERE kind='admin' AND digest=?", (digest(admin_token),))
            cookies.append(cookie("etf_admin", "", 0))
            return {"authenticated":False}
        if method == "POST" and route == "/admin/reply":
            if not admin:
                raise InvalidRequest(401, "管理登录已到期，请重新登录。")
            reply = message_text(data,"reply",2000)
            key = data.get("id")
            if type(key) is not int or key <= 0:
                raise InvalidRequest(400,"留言编号无效。")
            if not conn.execute("UPDATE messages SET reply=?,replied=? WHERE id=?", (reply,now,key)).rowcount:
                raise InvalidRequest(404, "没有找到这条留言。")
            return {"saved":True}
        raise InvalidRequest(404, "没有找到该项目。")


if __name__ == "__main__":
    if sys.argv[1:] != ["admin"]:
        sys.exit("使用 python tools/community.py admin 获取本机管理登录码。")
    print("一次性管理码（10 分钟内有效）", issue_login())
