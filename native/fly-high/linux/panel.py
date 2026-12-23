#!/usr/bin/env python3
"""Offline Linux panel. Never pass user text in process arguments."""
import json
from pathlib import Path
import shutil
import subprocess
import time


MODE_COMMANDS = {
    'dry': 'dry', 'dry run': 'dry', 'dry-run': 'dry', 'preview': 'dry',
    'guide': 'guide', 'guide mode': 'guide', 'గైడ్': 'guide', 'गाइड': 'guide',
}


class Session:
    def __init__(self, commands):
        self.commands = {**MODE_COMMANDS, **commands}
        self.language = 'en'
        self.mode = 'dry'
        self.draft = ''
        self.history = []
        self.paused = self.muted = False
        self.player = None

    def _record(self, label):
        # Fixed operation labels only; never store drafts or command arguments.
        self.history.insert(0, label)
        del self.history[10:]

    def silence(self):
        player, self.player = self.player, None
        if player is not None and player.poll() is None:
            player.terminate()
            try:
                player.wait(timeout=0.2)
            except subprocess.TimeoutExpired:
                player.kill()
                player.wait()

    def submit(self, text):
        text = text.strip()
        if not text:
            return 'empty'
        if len(text) > 800:
            return 'too_long'
        action = self.commands.get(text.lower().rstrip('.!?।').strip())
        self.silence()
        if action in ('stop', 'clear'):
            self.draft = ''
            self.paused = False
            self.history.clear()
            if action == 'stop':
                self.mode = 'dry'
        elif action in ('en', 'hi', 'te'):
            self.language = action
            self._record('Language · ' + action.upper())
        elif action in ('dry', 'guide'):
            self.mode = action
            self._record('Mode · ' + action)
        elif action in ('pause', 'resume'):
            self.paused = action == 'pause'
            self._record('Paused' if self.paused else 'Resumed')
        elif action in ('mute', 'unmute'):
            self.muted = action == 'mute'
            self._record('Muted' if self.muted else 'Unmuted')
        elif self.paused:
            return 'paused'
        else:
            self.draft = text
            self._record('Draft · updated')
        return action

    def speak(self):
        self.silence()
        if self.paused or self.muted or not self.draft:
            return 'Resume, unmute and add a draft first.'
        engine = shutil.which('espeak-ng')
        if not engine:
            return 'Read-aloud needs eSpeak NG.'
        try:
            self.player = subprocess.Popen(
                [engine, '-v', self.language, '--stdin'], stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self.player.stdin.write(self.draft.encode('utf-8'))
            self.player.stdin.close()
            self._record('Read aloud')
            return 'Speaking'
        except OSError:
            self.silence()
            return 'Playback unavailable'


def main():
    import tkinter as tk
    from tkinter import ttk
    session = Session(json.loads(Path(__file__).with_name('commands.json').read_text(encoding='utf-8')))
    root = tk.Tk()
    root.title('Spici Fly High')
    root.minsize(340, 330)
    pane = ttk.Frame(root, padding=16)
    pane.pack(fill='both', expand=True)
    pane.columnconfigure((0, 1), weight=1)
    status = tk.StringVar(value='Offline · microphone off')
    pin = tk.BooleanVar()
    ttk.Label(pane, text='Feel the vibes', font=('Sans', 19, 'bold')).grid(row=0,columnspan=2)
    ttk.Label(pane, textvariable=status).grid(row=1,columnspan=2,pady=8)
    ttk.Label(pane, text='Type a draft or command · English / తెలుగు / हिन्दी').grid(row=2,columnspan=2)
    entry = ttk.Entry(pane, width=32, exportselection=False)
    entry.grid(row=3,columnspan=2,sticky='ew',pady=6)
    entry.focus_set()
    preview = tk.Text(pane, width=32, height=4, wrap='word', state='disabled', exportselection=False)
    preview.grid(row=4,columnspan=2,sticky='nsew',pady=4)
    pane.rowconfigure(4,weight=1)
    scroll = ttk.Scrollbar(pane,command=preview.yview)
    scroll.grid(row=4,column=2,sticky='ns',pady=4)
    preview.config(yscrollcommand=scroll.set)
    languages = {'English':'en','తెలుగు':'te','हिंदी':'hi'}
    language = ttk.Combobox(pane,values=list(languages),state='readonly',width=14)
    ttk.Label(pane,text='Read-aloud language').grid(row=8,column=0)
    language.grid(row=8,column=1,sticky='ew',padx=2)
    language.current(0)
    language.bind('<<ComboboxSelected>>',lambda _:submit(language.get()))
    def submit(text, from_entry=False):
        action = session.submit(text)
        if action in ('empty','too_long','paused'):
            status.set({'empty':'Type a draft or command first.',
                        'too_long':'Draft unchanged. Limit is 800 characters.',
                        'paused':'Resume before applying this draft.'}[action])
            return
        if action in ('stop','clear') or from_entry:
            entry.delete(0,'end')
        if action in ('stop','clear',None):
            preview.config(state='normal')
            preview.delete('1.0','end')
            preview.insert('1.0',session.draft)
            preview.config(state='disabled')
        language.set(next(name for name,code in languages.items() if code==session.language))
        status.set(' · '.join([session.mode.title(), session.language.upper(),
                              'Paused' if session.paused else 'Ready',
                              'Muted' if session.muted else 'Sound on']))
        pause.config(text='Resume' if session.paused else 'Pause')
        mute.config(text='Unmute' if session.muted else 'Mute')
        mode_btn.config(text='Mode: ' + ('Guide' if session.mode == 'guide' else 'Dry-run'))
        recent.set('Last: ' + (session.history[0] if session.history else 'None'))
    def button(label, row, col, fn):
        b = ttk.Button(pane, text=label, command=fn)
        b.grid(row=row,column=col,sticky='ew',pady=4,padx=2)
        return b
    button('Apply',5,0,lambda:submit(entry.get(),True))
    button('Read draft',5,1,lambda:status.set('Apply or clear your input first.' if entry.get().strip() else session.speak()))
    pause = button('Pause',6,0,lambda:submit('resume' if session.paused else 'pause'))
    mute = button('Mute',6,1,lambda:submit('unmute' if session.muted else 'mute'))
    ttk.Checkbutton(pane,text='Always on top',variable=pin,
                    command=lambda:root.attributes('-topmost',pin.get())).grid(row=7,column=0)
    button('Stop and clear',7,1,lambda:submit('stop'))
    recent = tk.StringVar(value='Last: None')
    mode_btn = button('Mode: Dry-run',9,0,lambda:submit('dry' if session.mode == 'guide' else 'guide'))
    ttk.Label(pane,textvariable=recent).grid(row=9,column=1,sticky='w',padx=2)
    last = 0
    def escape(_):
        nonlocal last
        now = time.monotonic()
        if now-last < 0.6:
            submit('stop')
        last = now
    def poll():
        if session.player and session.player.poll() is not None:
            status.set('Playback unavailable' if session.player.returncode else 'Ready')
            session.player = None
        root.after(200,poll)
    root.bind('<Escape>',escape)
    entry.bind('<Return>',lambda _:submit(entry.get(),True))
    root.protocol('WM_DELETE_WINDOW',lambda:(session.silence(),root.destroy()))
    poll()
    try:
        root.mainloop()
    finally:
        session.silence()


if __name__ == '__main__':
    main()
