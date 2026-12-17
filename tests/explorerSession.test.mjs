import test from 'node:test';
import assert from 'node:assert/strict';

import { ExplorerSession, DEFAULT_FOLDER_PATH } from '../js/apps/explorerSession.js';
import { HOME_PATH } from '../js/filesystem.js';
import {
    BRONNIE_PAGE_SRC,
    BRONNIE_URL,
    HOME_URL,
    TERMINAL2SHELL_PAGE_SRC,
    TERMINAL2SHELL_URL
} from '../js/webRoutes.js';

test('ExplorerSession builds folder, computer, and web snapshots with status bar counts', () => {
    const session = new ExplorerSession();

    const docsRes = session.openFolder(DEFAULT_FOLDER_PATH);
    assert.equal(docsRes.changed, true);
    assert.equal(docsRes.sound, null);
    assert.equal(docsRes.snapshot.mode, 'folder');
    assert.equal(docsRes.snapshot.title, 'My Documents');
    assert.equal(docsRes.snapshot.addressValue, 'C:\\Documents and Settings\\sla-king\\My Documents');
    assert.deepEqual(docsRes.snapshot.folderItems.map((item) => item.label), ['My Music', 'My Pictures']);
    assert.match(docsRes.snapshot.statusBar.bytesText, /bytes$/);

    const compRes = session.openComputer({ notify: true });
    assert.equal(compRes.sound, 'navigate');
    assert.equal(compRes.snapshot.mode, 'computer');
    assert.equal(compRes.snapshot.title, 'My Computer');
    assert.equal(compRes.snapshot.statusBar.text, '3 objects');
    assert.equal(compRes.snapshot.statusBar.bytesText, '');
    assert.equal(compRes.snapshot.nav.canGoBack, true);
    assert.equal(compRes.snapshot.nav.canGoUp, true);

    const desktopRes = session.goUp();
    assert.equal(desktopRes.snapshot.mode, 'desktop');
    assert.equal(desktopRes.snapshot.title, 'Desktop');
    assert.equal(desktopRes.snapshot.nav.canGoUp, false);
    assert.deepEqual(desktopRes.snapshot.folderItems.map((item) => item.label), ['My Documents', 'My Computer']);
    assert.deepEqual(desktopRes.snapshot.statusBar, {
        isWeb: false,
        showBytes: false,
        text: '2 objects',
        icon: '',
        bytesText: '',
        infoText: '',
        infoIcon: ''
    });
    assert.equal(session.goUp().changed, false);

    const cDrive = session.openFolder(['C:']);
    assert.equal(cDrive.snapshot.title, 'Local Disk (C:)');
    const visibleNames = cDrive.snapshot.folderItems.map((item) => item.label);
    assert.ok(!visibleNames.includes('AUTOEXEC.BAT'));
    assert.ok(!visibleNames.includes('CONFIG.SYS'));
    assert.ok(visibleNames.includes('Documents and Settings'));
    assert.ok(visibleNames.includes('Program Files'));
    assert.ok(visibleNames.includes('WINDOWS'));

    const sys32 = session.openFolder(['C:', 'WINDOWS', 'system32']);
    assert.deepEqual(
        sys32.snapshot.folderItems.map((item) => item.label),
        ['cmd', 'mspaint', 'notepad', 'sol', 'winmine']
    );
    const notepadExe = sys32.snapshot.folderItems.find((item) => item.label === 'notepad');
    assert.deepEqual(notepadExe.path, ['C:', 'WINDOWS', 'system32', 'notepad.exe']);
    assert.equal(notepadExe.icon, 'assets/apps/notepad.png');
    assert.match(notepadExe.tooltip, /^Type: Application/);

    const wallpaper = session.openFolder(['C:', 'WINDOWS', 'Web', 'Wallpaper']);
    assert.equal(wallpaper.snapshot.folderItems[0].label, 'Bliss.jpg');
    assert.equal(wallpaper.snapshot.folderItems[0].icon, 'assets/shell/file_image.png');
});

test('ExplorerSession tracks history, up navigation, jumpToHistory, and Favorites', () => {
    const session = new ExplorerSession();
    const musicPath = [...DEFAULT_FOLDER_PATH, 'My Music'];

    session.openFolder(musicPath);
    session.openFolder(DEFAULT_FOLDER_PATH);
    // Duplicate push to same path should not create a new history entry
    session.openFolder(DEFAULT_FOLDER_PATH);
    assert.equal(session.history.length, 2);

    const backItems = session.getHistoryItems('back');
    assert.deepEqual(backItems.map((item) => item.label), ['My Music']);

    const backRes = session.goBack();
    assert.equal(backRes.sound, 'navigate');
    assert.deepEqual(backRes.snapshot.path, musicPath);
    assert.equal(session.getHistoryItems('forward')[0].label, 'My Documents');

    const fwdRes = session.goForward();
    assert.deepEqual(fwdRes.snapshot.path, DEFAULT_FOLDER_PATH);

    assert.equal(session.goUp().snapshot.title, 'sla-king');
    assert.equal(session.goUp().snapshot.title, 'Documents and Settings');
    assert.equal(session.goUp().snapshot.title, 'Local Disk (C:)');
    assert.equal(session.goUp().snapshot.mode, 'computer');
    assert.equal(session.goUp().snapshot.mode, 'desktop');
    assert.equal(session.goUp().changed, false);

    // Desktop-scoped My Documents uses folder_documents_16 and goes straight up to Desktop
    const desktopDocs = session.openFolder(DEFAULT_FOLDER_PATH, { scope: 'desktop' });
    assert.equal(desktopDocs.snapshot.windowIcon, 'assets/shell/folder_documents_16.png');
    assert.equal(desktopDocs.snapshot.addressValue, 'My Documents');
    const desktopMusic = session.openFolder(musicPath, { scope: 'desktop' });
    assert.equal(desktopMusic.snapshot.addressValue, 'C:\\Documents and Settings\\sla-king\\My Documents\\My Music');
    assert.equal(session.goUp().snapshot.addressValue, 'My Documents');
    assert.equal(session.goUp().snapshot.mode, 'desktop');

    // My Computer and disk paths use the normal folder icon and full path for My Documents
    const compDocs = session.openFolder(DEFAULT_FOLDER_PATH, { scope: 'computer' });
    assert.equal(compDocs.snapshot.windowIcon, 'assets/shell/folder_16.png');
    assert.equal(compDocs.snapshot.addressValue, 'C:\\Documents and Settings\\sla-king\\My Documents');
    assert.equal(session.goUp().snapshot.mode, 'computer');

    const diskProfile = session.openFolder(HOME_PATH, { scope: 'disk' });
    const myDocsDiskItem = diskProfile.snapshot.folderItems.find((item) => item.label === 'My Documents');
    assert.equal(myDocsDiskItem.icon, 'assets/shell/folder.png');

    const jumped = session.jumpToHistory(0);
    assert.deepEqual(jumped.snapshot.path, musicPath);

    const favorites = session.getFavorites();
    assert.equal(favorites.length, 2);
    assert.equal(favorites[0].kind, 'folder');
    assert.equal(favorites[0].label, 'Links');
    assert.ok(favorites[0].children.some((item) => item.url === BRONNIE_URL));
    assert.ok(favorites[0].children.some((item) => item.url === TERMINAL2SHELL_URL));
    assert.equal(favorites[1].kind, 'url');

    const foldersTree = session.getFoldersTree();
    assert.deepEqual(foldersTree.map((node) => node.label), ['Desktop']);
    assert.equal(foldersTree[0].icon, 'assets/shell/desktop_16.png');
    assert.deepEqual(
        foldersTree[0].children.map((node) => node.label),
        ['My Documents', 'My Computer']
    );
    assert.equal(foldersTree[0].children[0].icon, 'assets/shell/folder_documents_16.png');

    const myComputer = foldersTree[0].children[1];
    assert.deepEqual(
        myComputer.children.map((node) => node.label),
        ['Local Disk (C:)', 'Shared Documents', "sla-king's Documents"]
    );
    assert.equal(myComputer.children[0].icon, 'assets/shell/drive_local_16.png');
    assert.equal(myComputer.children[1].icon, 'assets/shell/folder_16.png');
    assert.equal(myComputer.children[2].icon, 'assets/shell/folder_16.png');

    const cDrive = myComputer.children[0];
    assert.deepEqual(
        cDrive.children.map((node) => node.label),
        ['Documents and Settings', 'Program Files', 'WINDOWS']
    );
    assert.ok(!cDrive.children.some((node) => node.label === 'AUTOEXEC.BAT'));
    const windowsNode = cDrive.children[2];
    assert.ok(windowsNode.children.some((node) => node.label === 'system32'));
});

test('ExplorerSession resolves address bar inputs, web URLs, files, errors, and autocomplete', () => {
    const session = new ExplorerSession();
    session.openFolder(DEFAULT_FOLDER_PATH);

    const emptyFolder = session.navigateFromAddress('   ');
    assert.equal(emptyFolder.changed, false);
    assert.deepEqual(emptyFolder.effect, { type: 'address-error', target: '' });

    const missingPath = session.navigateFromAddress('does_not_exist');
    assert.deepEqual(missingPath.effect, { type: 'address-error', target: 'does_not_exist' });

    const openDoc = session.navigateFromAddress('My Pictures\\profile_picture.png');
    assert.equal(openDoc.changed, false);
    assert.equal(openDoc.snapshot, null);
    assert.equal(openDoc.effect.type, 'open-file');
    assert.deepEqual(openDoc.effect.path, [...DEFAULT_FOLDER_PATH, 'My Pictures', 'profile_picture.png']);
    assert.equal(session.mode, 'folder');

    assert.deepEqual(session.getAutoCompleteMatches('c:'), ['C:\\']);
    assert.deepEqual(session.getAutoCompleteMatches('My '), [
        'My Music',
        'My Pictures'
    ]);
    assert.deepEqual(session.getAutoCompleteMatches('..\\Desktop'), ['..\\Desktop']);

    const toComp = session.navigateFromAddress('My Computer');
    assert.equal(toComp.snapshot.mode, 'computer');

    const toWeb = session.navigateFromAddress(BRONNIE_URL);
    assert.equal(toWeb.sound, 'navigate');
    assert.equal(toWeb.snapshot.mode, 'web');
    assert.equal(toWeb.snapshot.web.frameSrc, BRONNIE_PAGE_SRC);

    const toT2S = session.navigateFromAddress('terminal2shell.com');
    assert.equal(toT2S.sound, 'navigate');
    assert.equal(toT2S.snapshot.mode, 'web');
    assert.equal(toT2S.snapshot.web.url, TERMINAL2SHELL_URL);
    assert.equal(toT2S.snapshot.web.frameSrc, TERMINAL2SHELL_PAGE_SRC);

    const toMyDocs = session.navigateFromAddress('my documents');
    assert.equal(toMyDocs.snapshot.mode, 'folder');
    assert.equal(toMyDocs.snapshot.addressValue, 'My Documents');
    assert.equal(toMyDocs.snapshot.windowIcon, 'assets/shell/folder_documents_16.png');
    assert.equal(session.goUp().snapshot.mode, 'desktop');

    const toMusic = session.navigateFromAddress('My Documents\\My Music');
    assert.equal(toMusic.snapshot.title, 'My Music');
    assert.equal(toMusic.snapshot.addressValue, 'C:\\Documents and Settings\\sla-king\\My Documents\\My Music');
    assert.equal(session.goUp().snapshot.addressValue, 'My Documents');
    assert.equal(session.goUp().snapshot.mode, 'desktop');

    session.navigateFromAddress('My Documents');
    assert.deepEqual(session.getAutoCompleteMatches('My Documents\\My '), [
        'My Documents\\My Music',
        'My Documents\\My Pictures'
    ]);

    session.navigateFromAddress(BRONNIE_URL);

    const sameWeb = session.openWebUrl(BRONNIE_URL);
    assert.equal(sameWeb.changed, false);
    assert.equal(sameWeb.sound, 'navigate');
    assert.deepEqual(sameWeb.effect, { type: 'reload-frame' });

    assert.equal(session.stopWeb().effect.type, 'stop-web');
    assert.equal(session.refresh().effect.type, 'reload-frame');

    const webErr = session.navigateFromAddress('https://invalid.example');
    assert.equal(webErr.sound, 'error');
    assert.equal(webErr.snapshot.web.isError, true);
    assert.equal(webErr.snapshot.statusBar.text, 'The page cannot be displayed');
    assert.equal(webErr.snapshot.statusBar.showBytes, false);

    assert.equal(session.navigateFromAddress('').changed, false);
});

test('ExplorerSession implements IE6 shortcut reuse, forceNew, and direct web activation', () => {
    const webSession = new ExplorerSession();
    const initialResults = webSession.activate({
        mode: 'web',
        url: BRONNIE_URL,
        frameSrc: BRONNIE_PAGE_SRC,
        isError: false
    }, { isNew: true });

    assert.equal(initialResults.length, 1);
    assert.equal(initialResults[0].snapshot.web.url, BRONNIE_URL);
    assert.equal(initialResults[0].snapshot.web.frameSrc, BRONNIE_PAGE_SRC);
    assert.equal(webSession.history.length, 1);
    assert.equal(webSession.activate({ mode: 'web', url: BRONNIE_URL, isError: false }, { isNew: false }).length, 0);

    assert.equal(webSession.match({ mode: 'web', url: BRONNIE_URL, isError: false }), 1);
    assert.equal(webSession.match({ mode: 'web', url: HOME_URL, isError: false }), 1);
    assert.equal(webSession.match({ mode: 'web', url: BRONNIE_URL, forceNew: true }), 0);
    assert.equal(webSession.match({ mode: 'computer' }), 0);
    assert.equal(webSession.match({ mode: 'folder', path: HOME_PATH }), 0);

    const reusedNav = webSession.activate({ mode: 'web', url: HOME_URL, isError: false }, { isNew: false });
    assert.equal(reusedNav.length, 1);
    assert.equal(reusedNav[0].snapshot.web.url, HOME_URL);
    assert.equal(webSession.history.length, 2);

    const compSession = new ExplorerSession();
    compSession.activate({ mode: 'computer' }, { isNew: true });
    assert.equal(compSession.match({ mode: 'computer' }), 1);

    const folderSession = new ExplorerSession();
    folderSession.activate({ mode: 'folder', path: DEFAULT_FOLDER_PATH }, { isNew: true });
    assert.equal(folderSession.match({ mode: 'folder', path: DEFAULT_FOLDER_PATH }), 1);
    assert.equal(folderSession.match({ mode: 'folder', path: ['C:'] }), 0);
});
