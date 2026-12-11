import { XPWindow } from '../os/XPWindow.js';
import { MenuBar } from '../os/MenuBar.js';
import { Autocomplete } from '../os/Autocomplete.js';
import { define, open } from '../os/AppHost.js';
import { bridgeIframePointerDown, registerDismissiblePopup } from '../os/windowManager.js';
import { getExplorerMenus } from './explorerMenus.js';
import { ExplorerFindDialog } from './explorerFind.js';
import { DEFAULT_FOLDER_PATH, ExplorerSession } from './explorerSession.js';
import { HOME_PAGE_SRC, HOME_URL, resolveWebTarget } from '../webRoutes.js';
import {
    registerLinkFrame,
    showAboutInternetExplorer,
    showAddressError,
    showShellAbout
} from '../os/DialogManager.js';
import { SOUNDS, playSound } from '../os/AudioMixer.js';

const DEFAULT_FAVORITES_WIDTH = 208;
const MIN_FAVORITES_WIDTH = 140;

const NON_TEXT_INPUT_TYPES = new Set([
    "button",
    "submit",
    "reset",
    "checkbox",
    "radio",
    "file",
    "image",
    "range",
    "color",
    "hidden"
]);

function execClipboardCommand(doc, command, fallbackText) {
    if (doc.execCommand(command, false)) return true;
    navigator.clipboard?.writeText?.(fallbackText).catch(() => {});
    return false;
}

const EXPLORER_STATUS_BAR_FIELDS = [
    {
        key: "message",
        className: "xp-status-message",
        icon: "assets/file_internet_doc_16.png",
        text: ""
    },
    {
        key: "bytes",
        className: "xp-status-pane xp-status-pane-bytes xp-status-extra",
        keepEmpty: true
    },
    ...Array.from({ length: 4 }, (_unused, index) => ({
        key: `web-pane-${index}`,
        group: "web-pane",
        className: "xp-status-pane",
        keepEmpty: true
    })),
    {
        key: "info",
        className: "xp-status-info xp-status-my-computer",
        icon: "assets/nav_internet_16.png",
        text: "Internet"
    }
];

function createExplorerItem(label, iconSrc, tooltip, onDoubleClick) {
    const item = document.createElement("div");
    item.className = "explorer-item";
    item.title = tooltip;

    const icon = document.createElement("img");
    icon.className = "explorer-icon";
    icon.src = iconSrc;
    icon.alt = "";
    icon.draggable = false;

    const text = document.createElement("div");
    text.textContent = label;

    item.append(icon, text);
    item.addEventListener("dblclick", onDoubleClick);
    return item;
}

// File Explorer and Internet Explorer window
class ExplorerWindow extends XPWindow {
    constructor({ onOpenFile = null } = {}) {
        super({
            prefix: "explorer",
            templateId: "explorer-window-template",
            insertBeforeEl: document.getElementById("xp-error-window") || null,
            statusBarFields: EXPLORER_STATUS_BAR_FIELDS
        });

        this.bodyEl = this.winEl.querySelector(".explorer-body");
        this.toolbarEl = this.winEl.querySelector(".explorer-toolbar");
        this.backBtn = this.winEl.querySelector(".explorer-back-btn");
        this.backMenuBtn = this.winEl.querySelector(".explorer-back-menu-btn");
        this.backMenu = this.winEl.querySelector(".explorer-back-menu");
        this.forwardBtn = this.winEl.querySelector(".explorer-forward-btn");
        this.forwardMenuBtn = this.winEl.querySelector(".explorer-forward-menu-btn");
        this.forwardMenu = this.winEl.querySelector(".explorer-forward-menu");
        this.stopBtn = this.winEl.querySelector(".explorer-stop-btn");
        this.refreshBtn = this.winEl.querySelector(".explorer-refresh-btn");
        this.homeBtn = this.winEl.querySelector(".explorer-home-btn");
        this.toolbarSep = this.winEl.querySelector(".explorer-toolbar-sep");
        this.searchBtn = this.winEl.querySelector(".explorer-search-btn");
        this.favoritesBtn = this.winEl.querySelector(".explorer-favorites-btn");
        this.upBtn = this.winEl.querySelector(".explorer-up-btn");
        this.workspaceEl = this.winEl.querySelector(".explorer-workspace");
        this.favoritesPane = this.winEl.querySelector(".explorer-favorites-pane");
        this.favoritesResizer = this.winEl.querySelector(".explorer-favorites-resizer");
        this.favoritesCloseBtn = this.winEl.querySelector(".explorer-favorites-close");
        this.favoritesTree = this.winEl.querySelector(".explorer-favorites-tree");
        this.explItems = this.winEl.querySelector(".explorer-items");
        this.webErrorEl = this.winEl.querySelector(".explorer-web-error");
        this.explorerFrame = this.winEl.querySelector(".explorer-frame");
        this.addressCombo = this.winEl.querySelector(".explorer-address-combo");
        this.addressIcon = this.winEl.querySelector(".xp-address-icon");
        this.addressInput = this.winEl.querySelector(".explorer-address-field");
        this.addressMenu = this.winEl.querySelector(".explorer-address-menu");
        this.goBtn = this.winEl.querySelector(".explorer-go-btn");

        this.onOpenFile = onOpenFile;
        this.session = new ExplorerSession();
        this.justFocused = false;
        this.autocomplete = new Autocomplete();
        this.frameBridge = bridgeIframePointerDown(this.explorerFrame);
        this.unregisterLinkFrame = registerLinkFrame(this.explorerFrame);
        this.findDialog = new ExplorerFindDialog(this);
        this.lastEditTarget = "page";
        this.cleanupFrameListeners = null;
        this.cleanupFavoritesDrag = null;
        this.favoritesOpen = false;
        this.favoritesWidth = DEFAULT_FAVORITES_WIDTH;
        this.selectedFavoriteKey = null;
        this.expandedFavoriteFolders = new Set();

        this.unregisterPopups = [
            registerDismissiblePopup({
                isOpen: () => Boolean(this.addressMenu && !this.addressMenu.hidden),
                containsTarget: (target) => Boolean(this.addressCombo?.contains(target)),
                onClose: () => this.closeAutoComplete()
            }),
            registerDismissiblePopup({
                isOpen: () => Boolean(
                    (this.backMenu && !this.backMenu.hidden) ||
                    (this.forwardMenu && !this.forwardMenu.hidden)
                ),
                containsTarget: (target) => Boolean(this.toolbarEl?.contains(target)),
                onClose: () => this.closeHistoryMenus()
            })
        ];

        this.menuBar = new MenuBar({
            containerEl: this.bodyEl,
            insertBeforeEl: this.toolbarEl,
            brandLogo: "assets/start_xp_logo.png",
            menus: getExplorerMenus({
                getSnapshot: () => this.session.getSnapshot(),
                getFavorites: () => this.session.getFavorites(),
                isStatusBarVisible: () => this.isStatusBarVisible(),
                isFavoritesOpen: () => this.favoritesOpen,
                onToggleFavorites: () => this.toggleFavorites(),
                onGoBack: () => this.applyResult(this.session.goBack()),
                onGoForward: () => this.applyResult(this.session.goForward()),
                onGoUp: () => this.applyResult(this.session.goUp()),
                onHome: () => this.applyResult(this.session.goHome()),
                onClose: () => this.close(),
                onToggleStatusBar: () => this.toggleStatusBar(),
                onStop: () => this.applyResult(this.session.stopWeb()),
                onRefresh: () => this.applyResult(this.session.refresh()),
                onOpenWebUrl: (url) => this.applyResult(this.session.openWebUrl(url)),
                onOpenFile: (path, node) => this.openFile(path, node, { autoplay: true }),
                onShowAboutIe: () => showAboutInternetExplorer(this.id),
                onShowWindowsAbout: () => showShellAbout("windows", this.id),
                canCut: () => this.canCut(),
                canCopy: () => this.canCopy(),
                canPaste: () => this.canPaste(),
                onCut: () => this.cutSelection(),
                onCopy: () => this.copySelection(),
                onPaste: () => this.pasteText(),
                onSelectAll: () => this.selectAll(),
                onFind: () => this.findDialog.open()
            })
        });

        this.explorerFrame?.addEventListener("load", () => this.attachWebFrame());
        this.bindEvents();
    }

    onBlur() {
        this.menuBar?.close();
        this.closeAutoComplete();
        this.closeHistoryMenus();
    }

    onClose() {
        this.cleanupFavoritesDrag?.();
        this.findDialog?.destroy();
        this.menuBar?.destroy();
        this.cleanupFrameListeners?.();
        this.cleanupFrameListeners = null;
        this.frameBridge.detach();
        this.unregisterLinkFrame();
        this.closeAutoComplete();
        this.closeHistoryMenus();
        for (const unreg of this.unregisterPopups) {
            unreg();
        }
    }

    attachWebFrame() {
        this.cleanupFrameListeners?.();
        this.cleanupFrameListeners = null;
        this.frameBridge.attach();

        let doc = null;
        try {
            doc = this.explorerFrame?.contentDocument || null;
        } catch {
            return;
        }
        if (!doc) return;

        const markPageTarget = () => {
            this.lastEditTarget = "page";
        };
        const onKeyDown = (e) => this.handleWebShortcut(e);

        doc.addEventListener("pointerdown", markPageTarget);
        doc.addEventListener("focusin", markPageTarget);
        doc.addEventListener("keydown", onKeyDown);

        this.cleanupFrameListeners = () => {
            doc.removeEventListener("pointerdown", markPageTarget);
            doc.removeEventListener("focusin", markPageTarget);
            doc.removeEventListener("keydown", onKeyDown);
        };
    }

    handleWebShortcut(e) {
        if (this.session.mode !== "web") return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        const key = e.key.toLowerCase();
        if (key === "f") {
            e.preventDefault();
            e.stopPropagation();
            this.findDialog.open();
        } else if (key === "i") {
            e.preventDefault();
            e.stopPropagation();
            this.toggleFavorites();
        }
    }

    toggleFavorites(nextOpen = !this.favoritesOpen) {
        const shouldOpen = this.session.mode === "web" && Boolean(nextOpen);
        if (shouldOpen === this.favoritesOpen) return;
        this.favoritesOpen = shouldOpen;
        this.renderFavoritesPane();
    }

    applyFavoritesWidth(width) {
        this.favoritesWidth = width;
        if (this.favoritesPane) {
            this.favoritesPane.style.width = `${width}px`;
        }
    }

    renderFavoritesPane() {
        const visible = this.favoritesOpen && this.session.mode === "web";
        if (this.favoritesBtn) {
            this.favoritesBtn.setAttribute("aria-pressed", visible ? "true" : "false");
        }
        if (this.favoritesResizer) {
            this.favoritesResizer.hidden = !visible;
        }
        if (!this.favoritesPane) return;
        this.favoritesPane.hidden = !visible;
        if (!visible || !this.favoritesTree) return;

        this.applyFavoritesWidth(this.favoritesWidth);
        this.favoritesTree.innerHTML = "";
        this.appendFavoriteEntries(this.session.getFavorites(), this.favoritesTree, 0, "");
    }

    bindFavoritesResizer() {
        const resizer = this.favoritesResizer;
        if (!resizer || !this.favoritesPane) return;

        resizer.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 || this.favoritesPane.hidden) return;
            e.preventDefault();
            this.cleanupFavoritesDrag?.();

            const startX = e.clientX;
            const startWidth = this.favoritesPane.getBoundingClientRect().width || this.favoritesWidth;
            const pointerId = e.pointerId;
            resizer.setPointerCapture?.(pointerId);
            this.winEl.classList.add("is-resizing-favorites");

            const onPointerMove = (moveEvent) => {
                const workspaceWidth = this.workspaceEl?.clientWidth || 0;
                const maxWidth = Math.max(MIN_FAVORITES_WIDTH, Math.floor(workspaceWidth * 0.5));
                const nextWidth = Math.max(
                    MIN_FAVORITES_WIDTH,
                    Math.min(maxWidth, Math.round(startWidth + moveEvent.clientX - startX))
                );
                this.applyFavoritesWidth(nextWidth);
            };

            const cleanup = () => {
                if (resizer.hasPointerCapture?.(pointerId)) {
                    resizer.releasePointerCapture(pointerId);
                }
                this.winEl.classList.remove("is-resizing-favorites");
                resizer.removeEventListener("pointermove", onPointerMove);
                resizer.removeEventListener("pointerup", cleanup);
                resizer.removeEventListener("pointercancel", cleanup);
                resizer.removeEventListener("lostpointercapture", cleanup);
                this.cleanupFavoritesDrag = null;
            };

            this.cleanupFavoritesDrag = cleanup;
            resizer.addEventListener("pointermove", onPointerMove);
            resizer.addEventListener("pointerup", cleanup);
            resizer.addEventListener("pointercancel", cleanup);
            resizer.addEventListener("lostpointercapture", cleanup);
        });
    }

    appendFavoriteEntries(entries, container, depth, parentKey) {
        for (const entry of entries) {
            const itemKey = `${parentKey}/${entry.kind}:${entry.label}`;
            const isSelected = this.selectedFavoriteKey === itemKey;

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = isSelected ? "explorer-fav-item is-selected" : "explorer-fav-item";
            btn.setAttribute("role", "treeitem");
            btn.setAttribute("aria-selected", isSelected ? "true" : "false");
            btn.style.paddingLeft = `${4 + depth * 14}px`;

            const icon = document.createElement("img");
            icon.className = "explorer-fav-item-icon";
            icon.alt = "";
            icon.draggable = false;
            icon.src = entry.icon;

            const label = document.createElement("span");
            label.className = "explorer-fav-item-label";
            label.textContent = entry.label;
            btn.title = entry.label;
            btn.append(icon, label);

            if (entry.kind === "folder") {
                const expanded = this.expandedFavoriteFolders.has(itemKey);
                btn.setAttribute("aria-expanded", expanded ? "true" : "false");
                btn.addEventListener("click", () => {
                    this.selectedFavoriteKey = itemKey;
                    if (expanded) this.expandedFavoriteFolders.delete(itemKey);
                    else this.expandedFavoriteFolders.add(itemKey);
                    this.renderFavoritesPane();
                });
                if (expanded) {
                    const group = document.createElement("div");
                    group.className = "explorer-fav-group is-expanded";
                    group.setAttribute("role", "group");
                    group.appendChild(btn);
                    container.appendChild(group);
                    this.appendFavoriteEntries(entry.children, group, depth + 1, itemKey);
                } else {
                    container.appendChild(btn);
                }
            } else if (entry.kind === "url") {
                container.appendChild(btn);
                btn.disabled = !entry.url;
                btn.addEventListener("click", () => {
                    this.selectedFavoriteKey = itemKey;
                    const res = this.session.openWebUrl(entry.url);
                    this.applyResult(res);
                    if (!res?.changed) this.renderFavoritesPane();
                });
            } else {
                container.appendChild(btn);
                btn.addEventListener("click", () => {
                    this.selectedFavoriteKey = itemKey;
                    this.renderFavoritesPane();
                    this.openFile(entry.path, entry.node, { autoplay: true });
                });
            }
        }
    }

    getWebSearchTarget() {
        if (this.session.mode !== "web") return null;
        if (this.webErrorEl && !this.webErrorEl.hidden) {
            return this.webErrorEl;
        }
        if (this.explorerFrame && !this.explorerFrame.hidden) {
            try {
                return this.explorerFrame.contentDocument?.body || null;
            } catch {
                return null;
            }
        }
        return null;
    }

    getActiveEditableField() {
        if (this.lastEditTarget === "address" && this.addressInput) {
            return this.addressInput;
        }
        const active = this.getWebSearchTarget()?.ownerDocument?.activeElement;
        const win = active?.ownerDocument?.defaultView;
        if (!active || !win || active.readOnly || active.disabled) return null;
        if (active instanceof win.HTMLTextAreaElement) return active;
        if (active instanceof win.HTMLInputElement) {
            return NON_TEXT_INPUT_TYPES.has(active.type) ? null : active;
        }
        return null;
    }

    getPageSelection() {
        const root = this.getWebSearchTarget();
        if (!root) return null;
        const sel = root.ownerDocument.defaultView?.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
        const range = sel.getRangeAt(0);
        return root.contains(range.commonAncestorContainer) ? sel : null;
    }

    hasEditableSelection(field) {
        return Boolean(field && (field.selectionEnd ?? 0) > (field.selectionStart ?? 0));
    }

    canCut() {
        const field = this.getActiveEditableField();
        return this.hasEditableSelection(field);
    }

    canCopy() {
        const field = this.getActiveEditableField();
        if (field) return this.hasEditableSelection(field);
        return Boolean(this.getPageSelection()?.toString());
    }

    canPaste() {
        return Boolean(this.getActiveEditableField());
    }

    replaceFieldSelection(field, text) {
        const doc = field.ownerDocument;
        const start = field.selectionStart ?? field.value.length;
        const end = field.selectionEnd ?? start;
        field.focus();
        field.setSelectionRange(start, end);
        if (!doc.execCommand("insertText", false, text)) {
            field.setRangeText(text, start, end, "end");
            field.dispatchEvent(new Event("input", { bubbles: true }));
        }
    }

    runFieldClipboardCommand(field, command) {
        if (!this.hasEditableSelection(field)) return false;
        const start = field.selectionStart ?? 0;
        const end = field.selectionEnd ?? start;
        const selected = field.value.slice(start, end);
        field.focus();
        field.setSelectionRange(start, end);
        return execClipboardCommand(field.ownerDocument, command, selected);
    }

    cutSelection() {
        const field = this.getActiveEditableField();
        if (!this.hasEditableSelection(field)) return;
        if (!this.runFieldClipboardCommand(field, "cut")) {
            this.replaceFieldSelection(field, "");
        }
    }

    copySelection() {
        const field = this.getActiveEditableField();
        if (field) {
            this.runFieldClipboardCommand(field, "copy");
            return;
        }

        const sel = this.getPageSelection();
        const root = this.getWebSearchTarget();
        const text = sel?.toString();
        if (!root || !text) return;
        root.ownerDocument.defaultView?.focus?.();
        execClipboardCommand(root.ownerDocument, "copy", text);
    }

    async pasteText() {
        const field = this.getActiveEditableField();
        if (!field) return;
        const doc = field.ownerDocument;
        field.focus();
        try {
            this.replaceFieldSelection(field, await navigator.clipboard.readText());
        } catch {
            doc.execCommand("paste", false);
        }
    }

    selectAll() {
        const field = this.getActiveEditableField();
        if (field) {
            field.focus();
            field.select();
            return;
        }

        const root = this.getWebSearchTarget();
        if (!root) return;
        const doc = root.ownerDocument;
        const sel = doc.defaultView?.getSelection();
        if (!sel) return;
        const range = doc.createRange();
        range.selectNodeContents(root);
        sel.removeAllRanges();
        sel.addRange(range);
        doc.defaultView?.focus?.();
    }

    openFile(targetPath, node, options = { autoplay: true }) {
        return this.onOpenFile?.(targetPath, node, options) ?? false;
    }

    focusAddressInput() {
        this.addressInput?.focus();
    }

    closeHistoryMenus() {
        if (this.backMenu) this.backMenu.hidden = true;
        if (this.forwardMenu) this.forwardMenu.hidden = true;
        this.backMenuBtn?.setAttribute("aria-expanded", "false");
        this.forwardMenuBtn?.setAttribute("aria-expanded", "false");
    }

    openHistoryMenu(direction) {
        const isBack = direction === "back";
        const menuEl = isBack ? this.backMenu : this.forwardMenu;
        const toggleBtn = isBack ? this.backMenuBtn : this.forwardMenuBtn;
        if (!menuEl || !toggleBtn) return;

        const items = this.session.getHistoryItems(direction);
        if (items.length === 0) return;

        this.closeAutoComplete();
        this.closeHistoryMenus();
        menuEl.innerHTML = "";

        for (const entry of items) {
            const item = document.createElement("div");
            item.className = "explorer-history-item";
            item.textContent = entry.label;
            item.title = entry.title;
            item.addEventListener("pointerdown", (e) => e.preventDefault());
            item.addEventListener("click", () => {
                this.closeHistoryMenus();
                this.applyResult(this.session.jumpToHistory(entry.index));
            });
            menuEl.appendChild(item);
        }

        menuEl.hidden = false;
        toggleBtn.setAttribute("aria-expanded", "true");
    }

    renderNavButtons(nav) {
        if (this.backBtn) {
            this.backBtn.disabled = !nav.canGoBack;
            this.backBtn.title = nav.backLabel;
        }
        if (this.backMenuBtn) {
            this.backMenuBtn.disabled = !nav.canGoBack;
        }
        if (this.forwardBtn) {
            this.forwardBtn.disabled = !nav.canGoForward;
            this.forwardBtn.title = nav.forwardLabel;
        }
        if (this.forwardMenuBtn) {
            this.forwardMenuBtn.disabled = !nav.canGoForward;
        }
        for (const el of [this.stopBtn, this.refreshBtn, this.homeBtn, this.toolbarSep, this.searchBtn, this.favoritesBtn]) {
            if (el) el.hidden = !nav.isWeb;
        }
        if (this.upBtn) {
            this.upBtn.hidden = nav.isWeb;
            this.upBtn.disabled = !nav.canGoUp;
        }
        this.renderFavoritesPane();
    }

    renderStatusBar(status) {
        this.statusBarEl?.classList.toggle("xp-status-bar-web", status.isWeb);
        this.statusBarEl?.classList.toggle("xp-status-bar-folder", !status.isWeb);
        this.setStatusGroupVisible("web-pane", status.isWeb);
        this.setStatusText(status.text, status.icon);
        this.setStatusField("bytes", status.bytesText);
        this.setStatusInfo(status.infoText, status.infoIcon);
    }

    renderItemsSurface(isComputer) {
        this.explorerFrame.hidden = true;
        if (this.webErrorEl) this.webErrorEl.hidden = true;
        this.explItems.hidden = false;
        this.explItems.classList.toggle("explorer-computer-view", isComputer);
        this.explItems.innerHTML = "";
    }

    renderSnapshot(snapshot) {
        this.addressIcon?.setAttribute("src", snapshot.addressIcon);
        this.addressInput.value = snapshot.addressValue;
        this.setTitle(snapshot.title, snapshot.windowIcon);

        if (snapshot.mode === "web") {
            const { frameSrc, isError } = snapshot.web;
            this.explItems.hidden = true;
            this.explorerFrame.hidden = isError;
            if (this.webErrorEl) this.webErrorEl.hidden = !isError;
            if (!isError && this.explorerFrame.getAttribute("src") !== frameSrc) {
                this.explorerFrame.setAttribute("src", frameSrc);
            }
        } else if (snapshot.mode === "computer") {
            this.favoritesOpen = false;
            this.findDialog?.dialog?.win.close();
            this.renderItemsSurface(true);
            for (const sectionCfg of snapshot.computerSections) {
                const section = document.createElement("div");
                section.className = "explorer-section";

                const header = document.createElement("div");
                header.className = "explorer-section-header";
                header.textContent = sectionCfg.heading;

                const grid = document.createElement("div");
                grid.className = "explorer-section-items";
                for (const item of sectionCfg.items) {
                    grid.appendChild(
                        createExplorerItem(item.label, item.icon, item.tooltip, () => {
                            this.applyResult(this.session.openFolder(item.path, { notify: true }));
                        })
                    );
                }

                section.append(header, grid);
                this.explItems.appendChild(section);
            }
        } else {
            this.favoritesOpen = false;
            this.findDialog?.dialog?.win.close();
            this.renderItemsSurface(false);
            for (const item of snapshot.folderItems) {
                this.explItems.appendChild(
                    createExplorerItem(item.label, item.icon, item.tooltip, () => {
                        if (item.kind === "folder") {
                            this.applyResult(this.session.openFolder(item.path, { notify: true }));
                        } else {
                            this.openFile(item.path, item.node, { autoplay: true });
                        }
                    })
                );
            }
        }

        this.renderNavButtons(snapshot.nav);
        this.renderStatusBar(snapshot.statusBar);
    }

    reloadWebFrame() {
        try {
            if (this.explorerFrame.contentWindow?.location) {
                this.explorerFrame.contentWindow.location.reload();
                return;
            }
        } catch {
            // Reset the iframe src if reload is blocked
        }
        this.explorerFrame.src = this.session.webFrameSrc || HOME_PAGE_SRC;
    }

    applyResult(result) {
        if (!result) return;
        if (result.sound === "error") {
            playSound(SOUNDS.ERROR);
        } else if (result.sound === "navigate") {
            playSound(SOUNDS.START_NAVIGATION);
        }
        if (result.changed) {
            this.closeAutoComplete();
            this.closeHistoryMenus();
            this.renderSnapshot(result.snapshot);
        }
        const effect = result.effect;
        if (!effect) return;
        if (effect.type === "reload-frame") {
            this.addressInput.value = this.session.getAddressValue();
            this.reloadWebFrame();
        } else if (effect.type === "stop-web") {
            try {
                this.explorerFrame.contentWindow?.stop?.();
            } catch {
                // Ignore errors when stopping external pages
            }
        } else if (effect.type === "open-file") {
            this.openFile(effect.path, effect.node, { autoplay: true });
            this.addressInput.value = this.session.getAddressValue();
        } else if (effect.type === "address-error") {
            showAddressError(effect.target, this.id, () => requestAnimationFrame(() => this.focusAddressInput()));
        }
    }

    navigateFromAddressBar() {
        this.closeAutoComplete();
        this.applyResult(this.session.navigateFromAddress(this.addressInput.value));
    }

    updateAutoCompleteHighlight() {
        if (!this.addressMenu) return;
        const options = this.addressMenu.querySelectorAll(".explorer-address-option");
        options.forEach((opt, idx) => {
            const isActive = idx === this.autocomplete.index;
            opt.classList.toggle("active", isActive);
            if (isActive) {
                opt.scrollIntoView({ block: "nearest" });
            }
        });
    }

    closeAutoComplete() {
        if (this.addressMenu) {
            this.addressMenu.hidden = true;
        }
        this.autocomplete.reset();
    }

    renderAutoCompleteMenu(matches) {
        if (!this.addressMenu) return;
        if (matches.length === 0) {
            this.closeAutoComplete();
            return;
        }

        this.addressMenu.innerHTML = "";
        for (const match of matches) {
            const option = document.createElement("div");
            option.className = "explorer-address-option";
            option.textContent = match;

            option.addEventListener("pointerdown", (e) => e.preventDefault());
            option.addEventListener("click", () => {
                this.addressInput.value = match;
                this.closeAutoComplete();
                this.navigateFromAddressBar();
            });
            this.addressMenu.appendChild(option);
        }

        this.addressMenu.hidden = false;
    }

    applyCycleValue(val) {
        this.addressInput.value = val;
        this.addressInput.setSelectionRange(val.length, val.length);
        this.updateAutoCompleteHighlight();
    }

    stepCycle(step) {
        if (this.autocomplete.hasMatches() &&
            (this.autocomplete.hasInlineSuggestion ||
                this.autocomplete.index === -1 ||
                this.addressInput.value === this.autocomplete.current())) {
            const stepped = this.autocomplete.step(step);
            if (stepped) {
                this.applyCycleValue(stepped.match);
                return true;
            }
        }

        const matches = this.session.getAutoCompleteMatches(this.addressInput.value);
        if (matches.length === 0) return false;

        this.renderAutoCompleteMenu(matches);
        this.autocomplete.setMatches(matches, {
            prefix: this.addressInput.value,
            index: step > 0 ? 0 : matches.length - 1
        });
        this.applyCycleValue(this.autocomplete.current());
        return true;
    }

    bindEvents() {
        this.winEl.addEventListener("keydown", (e) => this.handleWebShortcut(e));

        const markPageTarget = () => {
            this.lastEditTarget = "page";
        };
        this.webErrorEl?.addEventListener("pointerdown", markPageTarget);
        this.webErrorEl?.addEventListener("focusin", markPageTarget);
        this.explorerFrame?.addEventListener("pointerdown", markPageTarget);
        this.explorerFrame?.addEventListener("focusin", markPageTarget);

        this.addressInput?.addEventListener("focus", () => {
            this.lastEditTarget = "address";
            this.justFocused = true;
        });

        this.addressInput?.addEventListener("mouseup", () => {
            if (this.justFocused && this.addressInput.selectionStart === this.addressInput.selectionEnd) {
                this.addressInput.select();
            }
            this.justFocused = false;
        });

        this.addressInput?.addEventListener("input", (e) => {
            this.justFocused = false;
            this.closeAutoComplete();

            const rawValue = this.addressInput.value;
            const matches = this.session.getAutoCompleteMatches(rawValue);
            this.renderAutoCompleteMenu(matches);
            if (matches.length === 0) return;

            const isDelete = e.inputType?.startsWith("delete");
            const isAtEnd = this.addressInput.selectionStart === rawValue.length &&
                this.addressInput.selectionEnd === rawValue.length;
            const endsWithSeparator = rawValue.endsWith("\\") || rawValue.endsWith("/");
            const isDrivePrefix = rawValue.trim().toLowerCase() === "c:";

            let inlineSuggested = false;
            let index = -1;
            if (!isDelete && !e.isComposing && isAtEnd && !endsWithSeparator && !isDrivePrefix) {
                const firstMatch = matches[0];
                if (firstMatch.length > rawValue.length) {
                    this.addressInput.value = rawValue + firstMatch.slice(rawValue.length);
                    this.addressInput.setSelectionRange(rawValue.length, this.addressInput.value.length);
                    inlineSuggested = true;
                    index = 0;
                }
            }

            this.autocomplete.setMatches(matches, {
                prefix: rawValue,
                index,
                inlineSuggested
            });
            if (inlineSuggested) {
                this.updateAutoCompleteHighlight();
            }
        });

        this.addressInput?.addEventListener("keydown", (e) => {
            if (e.key === "Tab" && this.session.mode === "folder") {
                e.preventDefault();
                this.stepCycle(e.shiftKey ? -1 : 1);
                return;
            }

            if ((e.key === "ArrowDown" || e.key === "ArrowUp") &&
                this.addressMenu &&
                !this.addressMenu.hidden &&
                this.autocomplete.hasMatches()) {
                e.preventDefault();
                if (e.key === "ArrowUp" && this.autocomplete.index === 0 && !this.autocomplete.hasInlineSuggestion) {
                    this.autocomplete.index = -1;
                    this.applyCycleValue(this.autocomplete.prefix);
                } else {
                    this.stepCycle(e.key === "ArrowDown" ? 1 : -1);
                }
                return;
            }

            if (e.key === "Enter") {
                e.preventDefault();
                this.navigateFromAddressBar();
            } else if (e.key === "Escape") {
                if (this.addressMenu && !this.addressMenu.hidden) {
                    e.preventDefault();
                    const prefix = this.autocomplete.prefix;
                    if (prefix && this.addressInput.value !== prefix) {
                        this.addressInput.value = prefix;
                        this.addressInput.setSelectionRange(prefix.length, prefix.length);
                    }
                    this.closeAutoComplete();
                } else {
                    this.closeAutoComplete();
                    this.addressInput.value = this.session.getAddressValue();
                    this.addressInput.select();
                }
            }
        });

        this.backBtn?.addEventListener("click", () => this.applyResult(this.session.goBack()));

        this.backMenuBtn?.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.backMenu && !this.backMenu.hidden) {
                this.closeHistoryMenus();
            } else {
                this.openHistoryMenu("back");
            }
        });

        this.forwardBtn?.addEventListener("click", () => this.applyResult(this.session.goForward()));

        this.forwardMenuBtn?.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.forwardMenu && !this.forwardMenu.hidden) {
                this.closeHistoryMenus();
            } else {
                this.openHistoryMenu("forward");
            }
        });

        this.stopBtn?.addEventListener("click", () => this.applyResult(this.session.stopWeb()));
        this.refreshBtn?.addEventListener("click", () => this.applyResult(this.session.refresh()));
        this.homeBtn?.addEventListener("click", () => this.applyResult(this.session.goHome()));
        this.favoritesBtn?.addEventListener("click", () => this.toggleFavorites());
        this.favoritesCloseBtn?.addEventListener("click", () => this.toggleFavorites(false));
        this.bindFavoritesResizer();
        this.upBtn?.addEventListener("click", () => this.applyResult(this.session.goUp()));
        this.goBtn?.addEventListener("click", () => this.navigateFromAddressBar());
    }
}

function activateExplorer(instance, input = {}, { isNew = false } = {}) {
    if (isNew) {
        instance.winEl.classList.toggle("explorer-web-size", input.mode === "web");
        if (input.mode === "web" && input.maximized) {
            instance.setMaximizedAppearance(true);
        }
    }
    for (const result of instance.session.activate(input, { isNew })) {
        instance.applyResult(result);
    }
}

export function defineExplorer({ onOpenFile = null } = {}) {
    define({
        id: "explorer",
        create: () => new ExplorerWindow({ onOpenFile }),
        match: (input, instance) => instance.session.match(input),
        activate: activateExplorer,
        closeBehavior: "destroy"
    });
}

export function initExplorer() {
    openWebExplorer({ maximized: true });
}

export function openExplorer(targetPath = [...DEFAULT_FOLDER_PATH]) {
    return open("explorer", { mode: "folder", path: targetPath });
}

export function openMyComputer() {
    return open("explorer", { mode: "computer" });
}

export function openWebExplorer({ maximized = false, url = HOME_URL } = {}) {
    const target = resolveWebTarget(url);
    const resolvedUrl = target ? target.url : url;
    const resolvedSrc = target ? target.frameSrc : url;

    return open("explorer", {
        mode: "web",
        url: resolvedUrl,
        frameSrc: resolvedSrc,
        isError: !target,
        maximized
    });
}
