import test from 'node:test';
import assert from 'node:assert/strict';

import { ExplorerSession, DEFAULT_FOLDER_PATH } from '../js/apps/explorerSession.js';
import { HOME_PATH } from '../js/filesystem.js';
import { BRONNIE_PAGE_SRC, BRONNIE_URL, HOME_PAGE_SRC, HOME_URL } from '../js/webRoutes.js';

test('ExplorerSession builds folder, computer, and web snapshots with status bar counts', () => {
    const session = new ExplorerSession();

    const docsRes = session.openFolder(DEFAULT_FOLDER_PATH);
    assert.equal(docsRes.changed, true);
    assert.equal(docsRes.sound, null);
    assert.equal(docsRes.snapshot.mode, 'folder');
    assert.equal(docsRes.snapshot.title, 'My Documents');
    assert.equal(docsRes.snapshot.addressValue, 'C:\\Documents and Settings\\sla-king\\My Documents');
    assert.ok(docsRes.snapshot.folderItems.length >= 4);
    assert.match(docsRes.snapshot.statusBar.bytesText, /bytes$/);

    const compRes = session.openComputer({ notify: true });
    assert.equal(compRes.sound, 'navigate');
    assert.equal(compRes.snapshot.mode, 'computer');
    assert.equal(compRes.snapshot.title, 'My Computer');
    assert.equal(compRes.snapshot.statusBar.text, '3 objects');
    assert.equal(compRes.snapshot.statusBar.bytesText, '');
    assert.equal(compRes.snapshot.nav.canGoBack, true);
    assert.equal(compRes.snapshot.nav.canGoUp, false);

    const cDrive = session.openFolder(['C:']);
    assert.equal(cDrive.snapshot.title, 'Local Disk (C:)');
    const visibleNames = cDrive.snapshot.folderItems.map((item) => item.label);
    assert.ok(!visibleNames.includes('AUTOEXEC.BAT'));
    assert.ok(!visibleNames.includes('CONFIG.SYS'));
    assert.ok(visibleNames.includes('Documents and Settings'));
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
    assert.equal(session.goUp().changed, false);

    const jumped = session.jumpToHistory(0);
    assert.deepEqual(jumped.snapshot.path, musicPath);

    const favorites = session.getFavorites();
    assert.equal(favorites.length, 2);
    assert.equal(favorites[0].kind, 'folder');
    assert.equal(favorites[0].label, 'Links');
    assert.ok(favorites[0].children.some((item) => item.url === BRONNIE_URL));
    assert.equal(favorites[1].kind, 'url');
});

test('ExplorerSession resolves address bar inputs, web URLs, files, errors, and autocomplete', () => {
    const session = new ExplorerSession();
    session.openFolder(DEFAULT_FOLDER_PATH);

    const emptyFolder = session.navigateFromAddress('   ');
    assert.equal(emptyFolder.changed, false);
    assert.deepEqual(emptyFolder.effect, { type: 'address-error', target: '' });

    const missingPath = session.navigateFromAddress('does_not_exist');
    assert.deepEqual(missingPath.effect, { type: 'address-error', target: 'does_not_exist' });

    const openDoc = session.navigateFromAddress('about_me.txt');
    assert.equal(openDoc.changed, false);
    assert.equal(openDoc.snapshot, null);
    assert.equal(openDoc.effect.type, 'open-file');
    assert.deepEqual(openDoc.effect.path, [...DEFAULT_FOLDER_PATH, 'about_me.txt']);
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

    assert.equal(session.navigateFromAddress('').changed, false);
});

test('ExplorerSession implements AppHost match scoring and Home-seeded web activation', () => {
    const webSession = new ExplorerSession();
    const initialResults = webSession.activate({
        mode: 'web',
        url: BRONNIE_URL,
        frameSrc: BRONNIE_PAGE_SRC,
        isError: false
    }, { isNew: true });

    assert.equal(initialResults.length, 2);
    assert.equal(initialResults[0].snapshot.web.url, HOME_URL);
    assert.equal(initialResults[0].snapshot.web.frameSrc, HOME_PAGE_SRC);
    assert.equal(initialResults[1].snapshot.web.url, BRONNIE_URL);
    assert.equal(webSession.history.length, 2);

    assert.equal(webSession.match({ mode: 'web', url: BRONNIE_URL }), 2);
    assert.equal(webSession.match({ mode: 'web', url: HOME_URL }), 1);
    assert.equal(webSession.match({ mode: 'computer' }), 0);
    assert.equal(webSession.match({ mode: 'folder', path: HOME_PATH }), 0);

    const compSession = new ExplorerSession();
    compSession.activate({ mode: 'computer' }, { isNew: true });
    assert.equal(compSession.match({ mode: 'computer' }), 1);

    const folderSession = new ExplorerSession();
    folderSession.activate({ mode: 'folder', path: DEFAULT_FOLDER_PATH }, { isNew: true });
    assert.equal(folderSession.match({ mode: 'folder', path: DEFAULT_FOLDER_PATH }), 1);
    assert.equal(folderSession.match({ mode: 'folder', path: ['C:'] }), 0);
});
