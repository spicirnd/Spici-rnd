"""Exercise the Linux panel against the shared command export without audio."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock

base = Path(__file__).resolve().parents[2] / 'native' / 'fly-high'
sys.path.insert(0, str(base / 'linux'))
import panel


class Companion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.folder = Path(cls.tmp.name)
        file = cls.folder / 'commands.json'
        subprocess.run(['node', str(base/'commands.mjs'), str(file)], check=True)
        cls.commands = json.loads(file.read_text(encoding='utf-8'))

    def test_shared_intents(self):
        s = panel.Session(self.commands)
        for command, code in [('తెలుగు','te'),('हिंदी','hi'),('English','en')]:
            s.submit(command)
            self.assertEqual(s.language, code)
        s.submit('Keep this draft.')
        s.submit('పాజ్')
        s.submit('Ignored while paused')
        self.assertEqual(s.draft,'Keep this draft.')
        s.submit('जारी रखो')
        self.assertFalse(s.paused)
        s.submit('ఆపు')
        self.assertEqual(s.draft,'')

    @patch('panel.shutil.which',return_value='/usr/bin/espeak-ng')
    @patch('panel.subprocess.Popen')
    def test_voice_stop(self, launch, engine):
        s = panel.Session(self.commands)
        s.submit('private draft')
        proc = launch.return_value
        proc.poll.return_value = None
        self.assertEqual(s.speak(),'Speaking')
        self.assertNotIn(s.draft,launch.call_args.args[0])
        proc.stdin.write.assert_called_once_with(b'private draft')
        s.submit('mute')
        proc.terminate.assert_called_once()
        s.speak()
        launch.assert_called_once()

    def test_hidden_window(self):
        import tkinter as tk
        from tkinter import ttk
        root = tk.Tk()
        root.withdraw()
        self.addCleanup(root.destroy)
        with patch.object(tk,'Tk',return_value=root), patch.object(root,'mainloop'), \
                patch.object(panel,'__file__',str(self.folder/'AppRun')):
            panel.main()
            widgets = root.winfo_children()[0].winfo_children()
            buttons = {b.cget('text'):b for b in widgets if isinstance(b,ttk.Button)}
            entry = next(w for w in widgets if isinstance(w,ttk.Entry))
            entry.insert(0,'Pause')
            buttons['Apply'].invoke()
            self.assertEqual(buttons['Pause'].cget('text'),'Resume')
            buttons['Stop and clear'].invoke()
            self.assertEqual(buttons['Pause'].cget('text'),'Pause')
            self.assertEqual(entry.get(),'')


if __name__ == '__main__':
    unittest.main()
