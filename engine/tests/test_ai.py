import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from mvbuild.ai import suggest
from mvbuild.config import AISettings


def test_real_http_adapter_with_local_stub(tmp_path):
    received = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            received.append((self.path, json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
            content = {"assignments": [{"slot": 1, "media_id": "view", "reason": "Matches theme"}]}
            payload = json.dumps({"message": {"content": json.dumps(content)}}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    from PIL import Image
    thumbnail = tmp_path / "thumbnail.jpg"
    Image.new("RGB", (160, 90), "blue").save(thumbnail)
    try:
        settings = AISettings(enabled=True, model="stub-vision", base_url=f"http://127.0.0.1:{server.server_port}")
        result = suggest(settings, [{"index": 0}, {"index": 1, "energy": 0.3}],
                         [{"id": "view", "path": "PRIVATE_SOURCE_PATH", "thumbnail": str(thumbnail)}], {0}, "calm")
        assert result[1]["media_id"] == "view"
        path, body = received[0]
        assert path == "/api/chat"
        assert body["stream"] is False
        prompt = json.loads(body["messages"][0]["content"])
        assert [s["index"] for s in prompt["slots"]] == [1]
        assert "PRIVATE_SOURCE_PATH" not in json.dumps(body)
        assert len(body["messages"][0]["images"]) == 1
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def test_cloud_endpoint_is_not_silently_used():
    settings = AISettings(enabled=True, model="x", base_url="https://example.com")
    with pytest.raises(ValueError, match="loopback"):
        suggest(settings, [], [], set(), "")
