# tier: fast
"""newproject._http verifies TLS against a CA bundle even when Python ships none (python.org builds)."""
import http.client
import os
import ssl
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import newproject as np  # noqa: E402


class FakeCtx:
    def __init__(self, ca):
        self.ca = ca
        self.loaded = []

    def cert_store_stats(self):
        return {"x509_ca": self.ca}

    def load_verify_locations(self, cafile=None):
        self.loaded.append(cafile)


class SslContext(unittest.TestCase):
    def setUp(self):
        np._ssl_context.cache_clear()
        self.addCleanup(np._ssl_context.cache_clear)

    def test_http_passes_the_context_to_its_https_handler(self):
        used = []

        def spy(conn, *a, **kw):
            used.append(kw.get("context"))
            raise OSError("stop before connecting")

        with mock.patch.object(np, "API", "https://127.0.0.1:9"), \
                mock.patch.dict(os.environ, {"no_proxy": "*"}), \
                mock.patch.object(http.client.HTTPSConnection, "__init__", spy), \
                self.assertRaisesRegex(OSError, "stop before connecting"):
            np._http("GET", "/gateway", "tok")
        self.assertEqual(len(used), 1)
        self.assertIs(used[0], np._ssl_context())
        self.assertEqual(used[0].verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(used[0].check_hostname)

    def test_empty_store_loads_ssl_cert_file(self):
        ctx = FakeCtx(0)
        with mock.patch("ssl.create_default_context", return_value=ctx), \
                mock.patch.dict(os.environ, {"SSL_CERT_FILE": "/some/bundle.pem"}), \
                mock.patch("os.path.exists", return_value=True):
            self.assertIs(np._ssl_context(), ctx)
        self.assertEqual(ctx.loaded, ["/some/bundle.pem"])

    def test_empty_store_falls_back_to_system_bundle(self):
        ctx = FakeCtx(0)
        env = {k: v for k, v in os.environ.items() if k != "SSL_CERT_FILE"}
        with mock.patch("ssl.create_default_context", return_value=ctx), \
                mock.patch.dict(os.environ, env, clear=True), \
                mock.patch("os.path.exists", side_effect=lambda p: p == "/etc/ssl/cert.pem"):
            np._ssl_context()
        self.assertEqual(ctx.loaded, ["/etc/ssl/cert.pem"])

    def test_populated_store_is_left_alone(self):
        ctx = FakeCtx(5)
        with mock.patch("ssl.create_default_context", return_value=ctx):
            np._ssl_context()
        self.assertEqual(ctx.loaded, [])

    def test_real_context_verifies(self):
        ctx = np._ssl_context()
        self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ctx.check_hostname)


if __name__ == "__main__":
    unittest.main()
