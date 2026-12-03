"""Verify the local inbox with an ephemeral database and three independent sessions."""
from contextlib import contextmanager
from http.cookiejar import CookieJar
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import tempfile
from threading import Thread
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

import community
from serve_live import Handler


@contextmanager
def server(handler):
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as httpd:
        thread = Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{httpd.server_port}"
        finally:
            httpd.shutdown()
            thread.join()


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class ModelFixture(BaseHTTPRequestHandler):
    def do_POST(self):
        msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert msg["model"] == "local-test"
        assert "公开行情" in msg["messages"][-1]["content"]
        body = json.dumps({"choices":[{"message":{"content":"adapter fixture"}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self,*args):
        pass


def verify():
    visitors=[build_opener(HTTPCookieProcessor(CookieJar())) for _ in range(3)]
    a,b,admin=visitors
    with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {"ETF_COMMUNITY_DIR":folder,
            "ETF_ASSISTANT_URL":"", "ETF_ASSISTANT_MODEL":"", "ETF_ASSISTANT_API_KEY":""}), server(QuietHandler) as origin:
        def request(who,path,data=None):
            headers={"Content-Type":"application/json","Origin":origin}
            body=None if data is None else json.dumps(data).encode()
            req=Request(origin+community.BASE+"/"+path,headers=headers,data=body)
            try:
                res=who.open(req,timeout=5)
            except HTTPError as exc:
                res=exc
            with res:
                return res.status,json.load(res)
        assert request(a,"status")== (200,{"inbox":True,"model":None})
        assert request(a,"messages")[1]["items"]==request(b,"messages")[1]["items"]==[]
        assert not list(Path(folder).iterdir())
        assert request(admin,"admin/messages")[0]==401
        for _ in range(2):assert request(a,"messages",{"body":"A","nonce":"nonce-for-A"})[0]==200
        assert request(b,"messages",{"body":"B","nonce":"nonce-for-A"})[0]==200
        mine=request(a,"messages")[1]["items"]
        assert [x["body"] for x in mine]==["A"]
        assert [x["body"] for x in request(b,"messages")[1]["items"]]==["B"]
        key=mine[0]["id"]
        assert request(b,"admin/reply",{"id":key,"reply":"test"})[0]==401
        login={"code":community.issue_login()}
        assert request(admin,"admin/login",login)[0]==200
        assert request(b,"admin/login",login)[0]==401
        assert len(request(admin,"admin/messages")[1]["items"])==2
        assert request(admin,"admin/reply",{"id":key,"reply":"管理员回复"})[0]==200
        assert request(a,"messages")[1]["items"][0]["reply"]=="管理员回复"
        assert request(b,"messages")[1]["items"][0]["reply"] is None
        assert request(admin,"admin/logout",{})[0]==200
        assert request(admin,"admin/messages")[0]==401
        with server(ModelFixture) as endpoint, patch.dict(os.environ,{"ETF_ASSISTANT_URL":endpoint, "ETF_ASSISTANT_MODEL":"local-test"}):
            assert request(a,"ask",{"question":"qa","context":"公开行情"})[1]["text"]=="adapter fixture"
    print("PASS visitor isolation, retry, single-use login, private reply, logout, optional model adapter")


if __name__=="__main__":
    verify()
