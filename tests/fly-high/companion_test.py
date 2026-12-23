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
        self.assertEqual(s.mode,'dry')
        self.assertEqual(s.history,[])

    def test_mode_and_redacted_history(self):
        s = panel.Session(self.commands)
        self.assertEqual(s.mode,'dry')
        s.submit('guide')
        self.assertEqual(s.mode,'guide')
        s.submit('secret draft text')
        self.assertEqual(s.history[0],'Draft · updated')
        self.assertNotIn('secret draft text',' '.join(s.history))
        for _ in range(15):
            s.submit('mute')
        self.assertEqual(len(s.history),10)
        s.submit('stop')
        self.assertEqual(s.mode,'dry')
        self.assertEqual(s.history,[])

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

    def test_draft_limits(self):
        s = panel.Session(self.commands)
        text = 'అ' * 800
        s.submit(text)
        self.assertEqual(s.submit(' '),'empty')
        self.assertEqual(s.submit('अ' * 801),'too_long')
        self.assertEqual(s.draft,text)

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
            preview = next(w for w in widgets if isinstance(w,tk.Text))
            language = next(w for w in widgets if isinstance(w,ttk.Combobox))
            text = 'అ' * 800
            entry.insert(0,text)
            buttons['Apply'].invoke()
            self.assertEqual(preview.get('1.0','end-1c'),text)
            self.assertEqual(preview.cget('state'),'disabled')
            entry.insert(0,'हिंदी')
            buttons['Apply'].invoke()
            self.assertEqual(language.get(),'हिंदी')
            entry.insert(0,'Pause')
            buttons['Apply'].invoke()
            self.assertEqual(buttons['Pause'].cget('text'),'Resume')
            entry.insert(0,'unsent')
            buttons['Apply'].invoke()
            self.assertEqual(entry.get(),'unsent')
            with patch.object(panel.Session,'speak') as speak:
                buttons['Read draft'].invoke()
                speak.assert_not_called()
            self.assertEqual(preview.get('1.0','end-1c'),text)
            buttons['Stop and clear'].invoke()
            self.assertEqual(preview.get('1.0','end-1c'),'')
            self.assertEqual(buttons['Pause'].cget('text'),'Pause')
            self.assertEqual(entry.get(),'')


if __name__ == '__main__':
    unittest.main()
