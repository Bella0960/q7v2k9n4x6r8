import unittest
import tempfile
from pathlib import Path
from contextlib import redirect_stdout
from io import StringIO
from zipfile import ZipFile
from artifact_check import inspect_entry, scan


class ArtifactCheck(unittest.TestCase):
    def test_no_literal_output(self):
        with tempfile.TemporaryDirectory() as root:
            sample = 'synthetic-only-value'
            Path(root,'fixture.js').write_text('admin_token="' + sample + '"')
            log = StringIO()
            with redirect_stdout(log):
                self.assertEqual(scan(Path(root)), {'literal-credential': 1})
            self.assertNotIn(sample, log.getvalue())

    def test_apk_members(self):
        with tempfile.TemporaryDirectory() as root:
            apk = Path(root,'fixture.apk')
            with ZipFile(apk, 'w') as out:
                out.writestr('assets/www/index.html', 'test')
                out.writestr('assets/fixture.jks', 'test')
            with redirect_stdout(StringIO()):
                self.assertEqual(scan(apk), {'private-file':1, 'embedded-web-or-model':1})

    def test_public_identifier_allowed(self):
        self.assertFalse(inspect_entry('admin/index.html', b'const admin_token = null;'))
        self.assertEqual(inspect_entry('worker/lib/app.js', b''), {'backend':1})

    def test_model_path_alone_does_not_exempt_content(self):
        self.assertEqual(inspect_entry('shared/voice-pack/pack/model-05.bin', b'ghp_' + b'x'*36),
                         {'provider-token': 1})
