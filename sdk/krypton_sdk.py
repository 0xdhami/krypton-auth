import http.client
import json
import threading
from urllib.parse import urlsplit

HEARTBEAT_SECONDS = 30
REQUEST_TIMEOUT_SECONDS = 10


class LicenseSession:
    def __init__(self, endpoint, app_id, key, device_id, version, on_revoked, app_secret=None):
        self._url = urlsplit(endpoint)
        if (self._url.scheme != "https" or not self._url.hostname or self._url.username is not None
                or self._url.query or self._url.fragment):
            raise ValueError("Provide an HTTPS Program API base URL.")
        if not all(isinstance(value, str) and value.strip() for value in (app_id, key, device_id, version)):
            raise ValueError("Provide the application ID, license key, installation ID, and app version.")
        if not callable(on_revoked):
            raise TypeError("Provide an access revocation handler.")

        self._lock = threading.Lock()
        self._stopped = threading.Event()
        login = self._post("sign-in", app_secret, {
            "appId": app_id, "key": key, "deviceId": device_id, "version": version,
        })
        token = login.get("token")
        if login.get("valid") is not True or not isinstance(token, str) or not token.strip():
            raise RuntimeError("The license session was not granted.")
        self._token = token
        self._thread = threading.Thread(target=self._heartbeat, args=(on_revoked,), daemon=True)
        self._thread.start()

    @property
    def active(self):
        return not self._stopped.is_set()

    def _post(self, route, token, payload=None):
        headers = {"Authorization": "Bearer " + token} if token else {}
        body = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload)
        client = http.client.HTTPSConnection(self._url.hostname, self._url.port, timeout=REQUEST_TIMEOUT_SECONDS)
        try:
            client.request("POST", self._url.path.rstrip("/") + "/" + route, body, headers)
            response = client.getresponse()
            if not 200 <= response.status < 300:
                raise RuntimeError(f"Licensing request failed (HTTP {response.status}).")
            return json.load(response)
        finally:
            client.close()

    def _heartbeat(self, on_revoked):
        while not self._stopped.wait(HEARTBEAT_SECONDS):
            try:
                if self._post("heartbeat", self._token).get("valid") is not True:
                    raise RuntimeError("License heartbeat refused.")
            except Exception as error:
                with self._lock:
                    if self._stopped.is_set():
                        return
                    self._stopped.set()
                on_revoked(error)
                return

    def close(self):
        with self._lock:
            if self._stopped.is_set():
                return
            self._stopped.set()
        if threading.current_thread() is not self._thread:
            self._thread.join()
        self._post("end", self._token)

    def __enter__(self):
        return self

    def __exit__(self, error_type, error, traceback):
        try:
            self.close()
        except Exception:
            if error is None:
                raise
