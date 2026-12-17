import test from 'node:test';
import assert from 'node:assert/strict';

import { createLauncher } from '../js/launcher.js';
import { createCommandInterpreter } from '../js/commands.js';
import { HOME_PATH, getNode, getPathString } from '../js/filesystem.js';

function createFakeApps() {
    const calls = [];
    const record = (name) => (...args) => {
        calls.push({ name, args });
        return { name, args };
    };
    return {
        calls,
        apps: {
            openWebExplorer: record('openWebExplorer'),
            openTerminal: record('openTerminal'),
            openBlankNotepad: record('openBlankNotepad'),
            openNotepad: record('openNotepad'),
            openPaint: record('openPaint'),
            openMediaPlayer: record('openMediaPlayer'),
            openPictureViewer: record('openPictureViewer'),
            openMinesweeper: record('openMinesweeper'),
            openSolitaire: record('openSolitaire'),
            openExplorer: record('openExplorer'),
            openMyComputer: record('openMyComputer')
        }
    };
}

test('Launcher routes app actions, link dialogs, and sound notifications', () => {
    const { calls, apps } = createFakeApps();
    const linkCalls = [];
    let sounds = 0;

    const launcher = createLauncher({
        openLink: (key) => linkCalls.push(key),
        playMenuSound: () => { sounds++; },
        apps
    });

    assert.equal(launcher.launchAppAction('cmd'), true);
    assert.equal(sounds, 1);
    assert.deepEqual(calls.at(-1), { name: 'openTerminal', args: [] });

    assert.equal(launcher.launchAppAction('email'), true);
    assert.equal(sounds, 1);
    assert.deepEqual(linkCalls, ['email']);

    assert.equal(launcher.launchAppAction('pictures'), true);
    assert.equal(sounds, 2);
    assert.deepEqual(calls.at(-1), {
        name: 'openExplorer',
        args: [[...HOME_PATH, 'My Documents', 'My Pictures']]
    });

    assert.equal(launcher.launchAppAction('non-existent'), false);
    assert.equal(sounds, 2);
});

test('Launcher dispatches files by type and resets recent documents per session', () => {
    const { calls, apps } = createFakeApps();
    const linkCalls = [];
    let sounds = 0;
    const launcher = createLauncher({
        openLink: (key) => linkCalls.push(key),
        playMenuSound: () => { sounds++; },
        apps
    });

    assert.deepEqual(
        launcher.getRecentDocuments().map((d) => ({ filename: d.filename, icon: d.icon })),
        [{ filename: "sla-king's homepage.url", icon: 'assets/shell/file_url_16.png' }]
    );

    const textPath = [...HOME_PATH, 'My Documents', 'resume_note.txt'];
    launcher.openTextDocument('resume_note.txt', 'hello', getPathString(textPath));
    assert.equal(launcher.getRecentDocuments()[0].filename, 'resume_note.txt');
    assert.equal(launcher.getRecentDocuments()[0].icon, 'assets/shell/file_text_16.png');
    assert.equal(calls.at(-1).name, 'openNotepad');

    const audioPath = [...HOME_PATH, 'My Documents', 'My Music', 'Show - Ado.mp3'];
    assert.equal(launcher.openFileNode(audioPath, getNode(audioPath), { autoplay: false }), true);
    assert.deepEqual(calls.at(-1), {
        name: 'openMediaPlayer',
        args: [{ trackPath: getPathString(audioPath), autoplay: false }]
    });
    assert.equal(launcher.getRecentDocuments()[0].filename, 'Show - Ado.mp3');
    assert.equal(launcher.getRecentDocuments()[0].icon, 'assets/shell/file_audio_16.png');

    const picPath = [...HOME_PATH, 'My Documents', 'My Pictures', 'profile_picture.png'];
    assert.equal(launcher.openFileNode(picPath), true);
    assert.deepEqual(calls.at(-1), {
        name: 'openPictureViewer',
        args: [{ imagePath: getPathString(picPath) }]
    });
    assert.equal(launcher.getRecentDocuments()[0].filename, 'profile_picture.png');
    assert.equal(launcher.getRecentDocuments()[0].icon, 'assets/shell/file_image_16.png');

    const urlPath = [...HOME_PATH, 'Favorites', 'Links', 'Terminal2Shell.url'];
    assert.equal(launcher.openFileNode(urlPath), true);
    assert.deepEqual(calls.at(-1), {
        name: 'openWebExplorer',
        args: [{ url: 'https://terminal2shell.com' }]
    });
    assert.equal(launcher.getRecentDocuments()[0].filename, 'Terminal2Shell.url');
    assert.equal(launcher.getRecentDocuments()[0].icon, 'assets/shell/file_url_16.png');

    const recentBeforeExe = launcher.getRecentDocuments().map((d) => d.filename);
    assert.equal(launcher.openFileNode(['C:', 'Program Files', 'Internet Explorer', 'iexplore.exe']), true);
    assert.equal(calls.at(-1).name, 'openWebExplorer');
    assert.equal(launcher.openFileNode(['C:', 'Program Files', 'Windows Media Player', 'wmplayer.exe']), true);
    assert.equal(calls.at(-1).name, 'openMediaPlayer');
    assert.equal(launcher.openFileNode(['C:', 'WINDOWS', 'explorer.exe']), true);
    assert.equal(calls.at(-1).name, 'openExplorer');
    assert.equal(launcher.openFileNode(['C:', 'WINDOWS', 'system32', 'winmine.exe']), true);
    assert.equal(calls.at(-1).name, 'openMinesweeper');
    assert.equal(launcher.openFileNode(['C:', 'Program Files', 'Outlook Express', 'msimn.exe']), true);
    assert.deepEqual(linkCalls, ['email']);
    assert.equal(sounds, 0);
    assert.deepEqual(launcher.getRecentDocuments().map((d) => d.filename), recentBeforeExe);

    const prevDocsCount = calls.length;
    const homepageRecent = launcher.getRecentDocuments().find((d) => d.filename === "sla-king's homepage.url");
    launcher.openRecentDocument(homepageRecent);
    assert.equal(calls.length, prevDocsCount + 1);
    assert.deepEqual(calls.at(-1), {
        name: 'openWebExplorer',
        args: [{ url: 'https://sla-king.github.io/home' }]
    });
    assert.equal(launcher.getRecentDocuments()[0].filename, "sla-king's homepage.url");

    const textRecent = launcher.getRecentDocuments().find((d) => d.filename === 'resume_note.txt');
    launcher.openRecentDocument(textRecent);
    assert.equal(calls.at(-1).name, 'openNotepad');

    assert.equal(launcher.openFileNode(['C:', 'nonexistent.txt']), false);

    for (let i = 0; i < 20; i++) {
        launcher.recordRecentDocument(`doc${i}.txt`, '', `C:\\doc${i}.txt`);
    }
    assert.equal(launcher.getRecentDocuments().length, 10);

    launcher.resetRecentDocuments();
    assert.deepEqual(
        launcher.getRecentDocuments().map((d) => d.filename),
        ["sla-king's homepage.url"]
    );
});

test('CommandInterpreter executes VFS commands, launch adapters, and completions', () => {
    const { calls, apps } = createFakeApps();
    const linkCalls = [];
    let sounds = 0;
    const launcher = createLauncher({
        openLink: (key) => linkCalls.push(key),
        playMenuSound: () => { sounds++; },
        apps
    });
    const interpreter = createCommandInterpreter({
        openExplorer: apps.openExplorer,
        openWebExplorer: apps.openWebExplorer,
        openFileNode: launcher.openFileNode,
        openTextDocument: launcher.openTextDocument
    });

    let cwd = [...HOME_PATH];
    const printed = [];
    let cleared = 0;
    let closed = 0;
    const context = {
        get cwd() { return cwd; },
        setCwd: (next) => { cwd = next; },
        print: (text) => printed.push(text),
        clearScreen: () => { cleared++; },
        closeWindow: () => { closed++; }
    };

    assert.equal(interpreter.execute('cd "My Documents"', context), true);
    assert.deepEqual(cwd, [...HOME_PATH, 'My Documents']);

    assert.equal(interpreter.execute('type "..\\Favorites\\sla-king\'s homepage.url"', context), true);
    assert.ok(printed.some((line) => line.length > 0));

    assert.equal(interpreter.execute('start iexplore', context), true);
    assert.deepEqual(calls.at(-1), { name: 'openWebExplorer', args: [] });

    assert.equal(interpreter.execute('notepad C:\\AUTOEXEC.BAT', context), true);
    assert.equal(calls.at(-1).name, 'openNotepad');
    assert.equal(launcher.getRecentDocuments()[0].filename, 'AUTOEXEC.BAT');

    assert.equal(interpreter.execute('explorer "My Music"', context), true);
    assert.deepEqual(calls.at(-1), {
        name: 'openExplorer',
        args: [[...HOME_PATH, 'My Documents', 'My Music']]
    });

    assert.equal(interpreter.execute('unknowncmd', context), false);
    assert.match(printed.at(-1), /'unknowncmd' is not recognized/);

    assert.equal(interpreter.execute('cls', context), true);
    assert.equal(cleared, 1);
    assert.equal(interpreter.execute('exit', context), true);
    assert.equal(closed, 1);

    const noteCompletions = interpreter.getCommandCompletions('note');
    assert.deepEqual(noteCompletions, ['notepad.exe']);
    assert.equal(interpreter.execute('""', context), true);
    assert.equal(interpreter.isPathCommand('CD'), true);
    assert.equal(interpreter.isPathCommand('gci'), true);
    assert.equal(interpreter.isPathCommand('Start-Process'), true);
    assert.equal(interpreter.isPathCommand('cls'), false);
});

test('Launcher skips recording recent documents when opening is blocked', () => {
    const blockedApps = {
        openNotepad: () => null,
        openMediaPlayer: () => null,
        openPictureViewer: () => null,
        openWebExplorer: () => null
    };
    const launcher = createLauncher({ apps: blockedApps });
    const initialRecent = launcher.getRecentDocuments().map((d) => d.filename);

    const textPath = [...HOME_PATH, 'My Documents', 'resume_note.txt'];
    assert.equal(launcher.openFileNode(textPath), false);
    assert.equal(launcher.openTextDocument('resume_note.txt', 'hello', getPathString(textPath)), null);

    const audioPath = [...HOME_PATH, 'My Documents', 'My Music', 'Show - Ado.mp3'];
    assert.equal(launcher.openFileNode(audioPath), false);

    const picPath = [...HOME_PATH, 'My Documents', 'My Pictures', 'profile_picture.png'];
    assert.equal(launcher.openFileNode(picPath), false);

    const urlPath = [...HOME_PATH, 'Favorites', 'Links', 'Terminal2Shell.url'];
    assert.equal(launcher.openFileNode(urlPath), false);

    assert.deepEqual(
        launcher.getRecentDocuments().map((d) => d.filename),
        initialRecent
    );
});
