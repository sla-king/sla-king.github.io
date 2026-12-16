const DEFAULT_SIDEBAR_WIDTH = 208;
const MIN_SIDEBAR_WIDTH = 140;

function pathKey(path) {
    return Array.isArray(path) ? path.join("\\").toLowerCase() : "";
}

function findNodeTrail(nodes, predicate, trail = []) {
    for (const node of nodes) {
        const nextTrail = [...trail, node];
        if (predicate(node)) return nextTrail;
        if (node.children?.length) {
            const found = findNodeTrail(node.children, predicate, nextTrail);
            if (found) return found;
        }
    }
    return null;
}

// Manages the draggable Explorer Bar sidebar (Favorites in IE, Folders in File Explorer)
export class ExplorerSidebar {
    constructor({ explorer, winEl, workspaceEl, favoritesBtn, foldersBtn }) {
        this.explorer = explorer;
        this.winEl = winEl;
        this.workspaceEl = workspaceEl;
        this.favoritesBtn = favoritesBtn;
        this.foldersBtn = foldersBtn;

        this.pane = winEl.querySelector(".explorer-sidebar-pane");
        this.titleEl = winEl.querySelector(".explorer-sidebar-title");
        this.actionsEl = winEl.querySelector(".explorer-favorites-actions");
        this.treeEl = winEl.querySelector(".explorer-sidebar-tree");
        this.resizer = winEl.querySelector(".explorer-sidebar-resizer");
        this.closeBtn = winEl.querySelector(".explorer-sidebar-close");

        this.openMode = null;
        this.width = DEFAULT_SIDEBAR_WIDTH;
        this.cleanupDrag = null;
        this.selectedFavoriteKey = null;
        this.expandedFavoriteFolders = new Set();
        this.selectedFolderId = null;
        this.expandedFolderIds = new Set();

        this.closeBtn?.addEventListener("click", () => {
            if (this.openMode) this.toggle(this.openMode, false);
        });
        this.bindResizer();
    }

    isOpen(mode) {
        return this.openMode === mode;
    }

    toggle(mode, forceOpen) {
        const shouldOpen = forceOpen !== undefined ? Boolean(forceOpen) : this.openMode !== mode;
        this.openMode = shouldOpen ? mode : null;
        if (this.openMode === "folders") {
            this.expandedFolderIds.clear();
            this.selectedFolderId = null;
            this.syncActiveFolder(this.explorer.session.getSnapshot());
        }
        this.render();
    }

    syncForSnapshot(snapshot) {
        if (this.openMode === "folders") {
            this.syncActiveFolder(snapshot);
        }
        this.render();
    }

    syncActiveFolder(snapshot) {
        const tree = this.explorer.session.getFoldersTree();
        let trail = null;
        if (snapshot.mode === "desktop") {
            trail = findNodeTrail(tree, (n) => n.id === "desktop");
        } else if (snapshot.mode === "computer") {
            trail = findNodeTrail(tree, (n) => n.id === "computer");
        } else if (snapshot.mode === "folder") {
            const targetKey = pathKey(snapshot.path);
            const scope = snapshot.folderScope || "disk";
            trail = (this.selectedFolderId &&
                findNodeTrail(tree, (n) => n.id === this.selectedFolderId && pathKey(n.path) === targetKey)) ||
                findNodeTrail(tree, (n) => n.scope === scope && pathKey(n.path) === targetKey) ||
                findNodeTrail(tree, (n) => pathKey(n.path) === targetKey);
        } else {
            this.selectedFolderId = null;
            return;
        }
        if (!trail) return;

        this.selectedFolderId = trail[trail.length - 1].id;
        for (const node of trail) {
            if (node.children?.length) {
                this.expandedFolderIds.add(node.id);
            }
        }
    }

    applyWidth(width) {
        this.width = width;
        if (this.pane) {
            this.pane.style.width = `${width}px`;
        }
    }

    render() {
        const isWeb = this.explorer.session.mode === "web";
        const visible = this.openMode === "favorites" || this.openMode === "folders";

        this.favoritesBtn?.setAttribute("aria-pressed", visible && isWeb && this.openMode === "favorites" ? "true" : "false");
        this.foldersBtn?.setAttribute("aria-pressed", visible && !isWeb && this.openMode === "folders" ? "true" : "false");
        if (this.resizer) this.resizer.hidden = !visible;
        if (!this.pane) return;

        this.pane.hidden = !visible;
        if (!visible || !this.treeEl) return;

        const isFavorites = this.openMode === "favorites";
        if (this.titleEl) this.titleEl.textContent = isFavorites ? "Favorites" : "Folders";
        if (this.actionsEl) this.actionsEl.hidden = !isFavorites;
        this.treeEl.classList.toggle("is-folders-tree", !isFavorites);

        this.applyWidth(this.width);
        this.treeEl.innerHTML = "";
        if (isFavorites) {
            this.appendFavoriteEntries(this.explorer.session.getFavorites(), this.treeEl, 0, "");
        } else {
            this.appendFolderEntries(this.explorer.session.getFoldersTree(), this.treeEl, 0);
        }
    }

    appendFavoriteEntries(entries, container, depth, parentKey) {
        for (const entry of entries) {
            const itemKey = `${parentKey}/${entry.kind}:${entry.label}`;
            const isSelected = this.selectedFavoriteKey === itemKey;
            const expanded = entry.kind === "folder" && this.expandedFavoriteFolders.has(itemKey);

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = isSelected ? "xp-reset-btn explorer-fav-item is-selected" : "xp-reset-btn explorer-fav-item";
            btn.setAttribute("role", "treeitem");
            btn.setAttribute("aria-selected", isSelected ? "true" : "false");
            btn.style.paddingLeft = `${(depth > 0 || expanded ? 5 : 6) + depth * 19}px`;
            btn.title = entry.label;

            const icon = document.createElement("img");
            icon.className = "explorer-fav-item-icon";
            icon.alt = "";
            icon.draggable = false;
            icon.src = entry.icon;

            const label = document.createElement("span");
            label.className = "explorer-fav-item-label";
            label.textContent = entry.label;
            btn.append(icon, label);

            if (entry.kind === "folder") {
                btn.setAttribute("aria-expanded", expanded ? "true" : "false");
                btn.addEventListener("click", () => {
                    this.selectedFavoriteKey = itemKey;
                    if (expanded) this.expandedFavoriteFolders.delete(itemKey);
                    else this.expandedFavoriteFolders.add(itemKey);
                    this.render();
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
                    const res = this.explorer.session.openWebUrl(entry.url);
                    this.explorer.applyResult(res);
                    if (!res?.changed) this.render();
                });
            } else {
                container.appendChild(btn);
                btn.addEventListener("click", () => {
                    this.selectedFavoriteKey = itemKey;
                    this.render();
                    this.explorer.openFile(entry.path, entry.node, { autoplay: true });
                });
            }
        }
    }

    appendFolderEntries(entries, container, depth) {
        for (const entry of entries) {
            const isDesktopRoot = entry.kind === "desktop";
            const hasChildren = Boolean(entry.children?.length);
            const expanded = hasChildren && (isDesktopRoot || this.expandedFolderIds.has(entry.id));
            const isSelected = this.selectedFolderId === entry.id;

            const row = document.createElement("div");
            row.className = "explorer-tree-row";
            row.style.paddingLeft = isDesktopRoot ? "4px" : `${6 + Math.max(0, depth - 1) * 16}px`;

            if (!isDesktopRoot) {
                if (hasChildren) {
                    const toggleBtn = document.createElement("button");
                    toggleBtn.type = "button";
                    toggleBtn.className = "xp-reset-btn explorer-tree-toggle";
                    toggleBtn.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} ${entry.label}`);
                    toggleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");

                    const toggleIcon = document.createElement("img");
                    toggleIcon.className = "explorer-tree-toggle-icon";
                    toggleIcon.alt = "";
                    toggleIcon.draggable = false;
                    toggleIcon.src = expanded ? "assets/explorer/tree_collapse.png" : "assets/explorer/tree_expand.png";
                    toggleBtn.appendChild(toggleIcon);

                    toggleBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (expanded) this.expandedFolderIds.delete(entry.id);
                        else this.expandedFolderIds.add(entry.id);
                        this.render();
                    });
                    row.appendChild(toggleBtn);
                } else {
                    const spacer = document.createElement("span");
                    spacer.className = "explorer-tree-spacer";
                    spacer.setAttribute("aria-hidden", "true");
                    row.appendChild(spacer);
                }
            }

            const nodeBtn = document.createElement("button");
            nodeBtn.type = "button";
            nodeBtn.className = isSelected ? "xp-reset-btn explorer-tree-node is-selected" : "xp-reset-btn explorer-tree-node";
            nodeBtn.setAttribute("role", "treeitem");
            nodeBtn.setAttribute("aria-selected", isSelected ? "true" : "false");
            nodeBtn.title = entry.label;

            const icon = document.createElement("img");
            icon.className = "explorer-fav-item-icon";
            icon.alt = "";
            icon.draggable = false;
            icon.src = entry.icon;

            const label = document.createElement("span");
            label.className = "explorer-tree-label";
            label.textContent = entry.label;
            nodeBtn.append(icon, label);

            nodeBtn.addEventListener("click", () => {
                this.selectedFolderId = entry.id;
                const res = entry.kind === "desktop"
                    ? this.explorer.session.openDesktop({ notify: true })
                    : entry.kind === "computer"
                        ? this.explorer.session.openComputer({ notify: true })
                        : this.explorer.session.openFolder(entry.path, { notify: true, scope: entry.scope || "disk" });
                this.explorer.applyResult(res);
                if (!res?.changed) this.render();
            });

            row.appendChild(nodeBtn);
            container.appendChild(row);

            if (expanded) {
                this.appendFolderEntries(entry.children, container, depth + 1);
            }
        }
    }

    bindResizer() {
        const resizer = this.resizer;
        if (!resizer || !this.pane) return;

        resizer.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 || this.pane.hidden) return;
            e.preventDefault();
            this.cleanupDrag?.();

            const startX = e.clientX;
            const startWidth = this.pane.getBoundingClientRect().width || this.width;
            const pointerId = e.pointerId;
            resizer.setPointerCapture?.(pointerId);
            this.winEl.classList.add("is-resizing-sidebar");

            const onPointerMove = (moveEvent) => {
                const workspaceWidth = this.workspaceEl?.clientWidth || 0;
                const maxWidth = Math.max(MIN_SIDEBAR_WIDTH, Math.floor(workspaceWidth * 0.5));
                const nextWidth = Math.max(
                    MIN_SIDEBAR_WIDTH,
                    Math.min(maxWidth, Math.round(startWidth + moveEvent.clientX - startX))
                );
                this.applyWidth(nextWidth);
            };

            const cleanup = () => {
                if (resizer.hasPointerCapture?.(pointerId)) {
                    resizer.releasePointerCapture(pointerId);
                }
                this.winEl.classList.remove("is-resizing-sidebar");
                resizer.removeEventListener("pointermove", onPointerMove);
                resizer.removeEventListener("pointerup", cleanup);
                resizer.removeEventListener("pointercancel", cleanup);
                resizer.removeEventListener("lostpointercapture", cleanup);
                this.cleanupDrag = null;
            };

            this.cleanupDrag = cleanup;
            resizer.addEventListener("pointermove", onPointerMove);
            resizer.addEventListener("pointerup", cleanup);
            resizer.addEventListener("pointercancel", cleanup);
            resizer.addEventListener("lostpointercapture", cleanup);
        });
    }

    destroy() {
        this.cleanupDrag?.();
    }
}
