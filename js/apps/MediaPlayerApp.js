import { XPWindow } from '../os/XPWindow.js';
import { define, open } from '../os/AppHost.js';
import { registerDismissiblePopup } from '../os/windowManager.js';
import { audioMixer } from '../os/AudioMixer.js';
import {
    HOME_PATH,
    getNode,
    getPathString,
    isAudioFile,
    isFileNode,
    listFilesInFolder,
    resolvePath
} from '../filesystem.js';

const MUSIC_FOLDER_PATH = [...HOME_PATH, "My Documents", "My Music"];

function extractYouTubeId(urlString) {
    if (typeof urlString !== "string") return "";
    let parsed;
    try {
        parsed = new URL(urlString.trim());
    } catch {
        return "";
    }
    if (parsed.hostname.includes("youtu.be")) {
        return parsed.pathname.slice(1).split("/")[0];
    }
    if (parsed.hostname.includes("youtube.com")) {
        if (parsed.pathname.startsWith("/embed/")) {
            return parsed.pathname.slice("/embed/".length).split("/")[0];
        }
        return parsed.searchParams.get("v") || "";
    }
    return "";
}

function formatTime(totalSeconds) {
    const secs = Math.max(0, Math.floor(totalSeconds || 0));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function resolveTrackTarget(trackPath) {
    if (!trackPath) return null;
    const parts = Array.isArray(trackPath) ? trackPath : resolvePath(trackPath);
    const node = parts ? getNode(parts) : null;
    const videoId = isFileNode(node) ? extractYouTubeId(node.content) : "";
    if (!videoId) return null;
    return {
        name: parts[parts.length - 1],
        url: node.content,
        videoId,
        pathString: getPathString(parts)
    };
}

// Windows Media Player window (plays YouTube tracks from My Music)
class MediaPlayerApp extends XPWindow {
    constructor() {
        const winEl = document.getElementById("media-player-window");
        super({
            id: "media-player",
            winEl,
            resizable: [{ el: winEl.querySelector(".corona-grippy"), dir: "se" }],
            maximizable: true,
            minWidth: 350,
            hardMinWidth: true,
            statusBar: false
        });

        this.screenEl = winEl.querySelector(".wmp-screen");
        this.hostEl = document.getElementById("wmp-yt-host");
        this.stoppedTitleEl = winEl.querySelector(".wmp-stopped-title");
        this.playlistColEl = winEl.querySelector(".wmp-playlist-col");
        this.playlistEl = winEl.querySelector(".wmp-playlist");
        this.statusGlyphEl = winEl.querySelector(".wmp-status-glyph");
        this.statusTextEl = winEl.querySelector(".wmp-status-text");
        this.trackTimeEl = winEl.querySelector(".wmp-tracktime");
        this.playBtnEl = winEl.querySelector(".wmp-play-btn");
        this.muteBtnEl = winEl.querySelector(".wmp-mute-btn");
        this.shuffleBtnEl = winEl.querySelector(".wmp-shuffle-btn");
        this.seekWrapEl = winEl.querySelector(".wmp-seek-wrap");
        this.seekEl = winEl.querySelector(".wmp-seek");
        this.volumeWrapEl = winEl.querySelector(".wmp-volume-wrap");
        this.volumeEl = winEl.querySelector(".wmp-volume");

        this.currentTrack = null;
        this.playlistTracks = [];
        this.ytPlayer = null;
        this.ytReady = false;
        this.ytApiPromise = null;
        this.progressTimer = null;
        this.isStopped = false;
        this.isPlaying = false;
        this.isMuted = false;
        this.isSeeking = false;
        this.isShuffled = false;
        this.shuffleOrder = [];
        this.shuffleIndex = -1;
        this.recentPlays = [];
        this.currentVolume = this.volumeEl
            ? Math.round(Number(this.volumeEl.value || 0.7) * 100)
            : 70;
        this.masterVolume = 0.7;
        this.masterMuted = false;
        this.pendingLoad = null;

        audioMixer.subscribe((audioState) => this.setMasterAudio(audioState));
        this.bindControls();
        this.updateShuffleButtonUI();
        this.updateVolumeFillUI();
        this.updateSeekFillUI();
    }

    onClose() {
        this.seekEl?.classList.remove("is-thumb-hover");
        this.volumeEl?.classList.remove("is-thumb-hover");
        this.currentTrack = null;
        this.shuffleOrder = [];
        this.shuffleIndex = -1;
        this.destroyPlayer();
        this.setStoppedScreen(true);
    }

    bindControls() {
        this.playBtnEl?.addEventListener("click", () => {
            if (!this.currentTrack) {
                if (this.playlistTracks.length > 0) {
                    const firstPath = this.isShuffled
                        ? this.nextShufflePath()
                        : this.playlistTracks[0].pathString;
                    if (firstPath) {
                        this.playTrackPath(firstPath);
                    }
                }
                return;
            }
            if (this.isStopped || !this.ytPlayer) {
                this.playVideoWithPlayer(this.currentTrack.videoId, true);
                return;
            }
            if (this.ytReady && typeof this.ytPlayer.getPlayerState === "function") {
                if (this.isPlaying) {
                    this.ytPlayer.pauseVideo();
                } else {
                    this.ytPlayer.playVideo();
                }
            }
        });

        this.winEl.querySelector(".wmp-stop-btn")?.addEventListener("click", () => {
            this.stopProgressPolling();
            if (this.ytPlayer && this.ytReady && typeof this.ytPlayer.stopVideo === "function") {
                this.ytPlayer.stopVideo();
            } else {
                this.destroyPlayer();
            }
            this.setStoppedScreen(true);
        });

        this.winEl.querySelector(".wmp-prev-btn")?.addEventListener("click", () => this.stepTrack(-1));
        this.winEl.querySelector(".wmp-next-btn")?.addEventListener("click", () => this.stepTrack(1));

        this.winEl.querySelector(".wmp-rew-btn")?.addEventListener("click", () => {
            if (this.ytPlayer && this.ytReady && !this.isStopped && typeof this.ytPlayer.getCurrentTime === "function") {
                this.ytPlayer.seekTo(Math.max(0, (this.ytPlayer.getCurrentTime() || 0) - 10), true);
                this.syncProgress();
            } else {
                this.stepTrack(-1);
            }
        });

        this.winEl.querySelector(".wmp-ff-btn")?.addEventListener("click", () => {
            if (this.ytPlayer && this.ytReady && !this.isStopped && typeof this.ytPlayer.getCurrentTime === "function") {
                const duration = this.ytPlayer.getDuration() || 0;
                const nextTime = Math.min(duration || Infinity, (this.ytPlayer.getCurrentTime() || 0) + 10);
                this.ytPlayer.seekTo(nextTime, true);
                this.syncProgress();
            } else {
                this.stepTrack(1);
            }
        });

        this.seekEl?.addEventListener("pointerdown", () => {
            this.isSeeking = true;
        });

        this.seekEl?.addEventListener("input", () => {
            this.updateSeekFillUI();
            if (this.trackTimeEl) {
                this.trackTimeEl.textContent = formatTime(Number(this.seekEl.value));
            }
        });

        const commitSeek = () => {
            if (this.ytPlayer && this.ytReady && !this.isStopped && typeof this.ytPlayer.seekTo === "function") {
                this.ytPlayer.seekTo(Number(this.seekEl.value), true);
            }
            this.isSeeking = false;
        };

        this.seekEl?.addEventListener("change", commitSeek);
        this.seekEl?.addEventListener("pointerup", commitSeek);
        this.seekEl?.addEventListener("pointercancel", () => {
            this.isSeeking = false;
        });

        this.muteBtnEl?.addEventListener("click", () => {
            this.updateMuteButtonUI(!this.isMuted);
            this.applyAudioSettings();
        });

        this.shuffleBtnEl?.addEventListener("click", () => this.setShuffle(!this.isShuffled));

        this.volumeEl?.addEventListener("input", () => {
            this.currentVolume = Math.round(Number(this.volumeEl.value) * 100);
            if (this.currentVolume > 0 && this.isMuted) {
                this.updateMuteButtonUI(false);
            }
            this.updateVolumeFillUI();
            this.applyAudioSettings();
        });

        this.bindThumbHover(this.seekEl, 25);
        this.bindThumbHover(this.volumeEl, 9);
        this.bindModeDropdown();
    }

    bindThumbHover(inputEl, thumbWidth) {
        if (!inputEl) return;
        const updateHover = (e) => {
            const rect = inputEl.getBoundingClientRect();
            const min = Number(inputEl.min) || 0;
            const max = Number(inputEl.max) || 0;
            const val = Number(inputEl.value) || 0;
            const ratio = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
            const thumbLeft = rect.left + Math.max(0, rect.width - thumbWidth) * ratio;
            const isOverThumb = (
                e.clientX >= thumbLeft &&
                e.clientX <= thumbLeft + thumbWidth &&
                e.clientY >= rect.top &&
                e.clientY <= rect.bottom
            );
            inputEl.classList.toggle("is-thumb-hover", isOverThumb);
        };
        const clearHover = () => inputEl.classList.remove("is-thumb-hover");
        inputEl.addEventListener("pointermove", updateHover);
        inputEl.addEventListener("pointerup", updateHover);
        inputEl.addEventListener("pointerleave", clearHover);
        inputEl.addEventListener("pointercancel", clearHover);
    }

    bindModeDropdown() {
        const modeDropdown = this.winEl.querySelector(".wmp-mode-dropdown");
        const modeBtn = this.winEl.querySelector(".wmp-mode-select");
        const modeIcon = this.winEl.querySelector(".wmp-mode-icon");
        const modeLabel = this.winEl.querySelector(".wmp-mode-label");
        const modeMenu = this.winEl.querySelector(".wmp-mode-menu");
        const modeOptions = this.winEl.querySelectorAll(".wmp-mode-option");

        const closeModeMenu = () => {
            if (!modeMenu || !modeBtn) return;
            modeMenu.hidden = true;
            modeBtn.setAttribute("aria-expanded", "false");
        };

        this.setPlaylistVisible = (showPlaylist) => {
            const visible = Boolean(showPlaylist);
            if (this.playlistColEl) {
                this.playlistColEl.hidden = !visible;
            }
            const targetView = visible ? "playlist" : "now-playing";
            const matchedOpt = Array.from(modeOptions).find((opt) => opt.dataset.wmpView === targetView);
            if (matchedOpt) {
                if (modeIcon && matchedOpt.dataset.icon) {
                    modeIcon.src = matchedOpt.dataset.icon;
                }
                if (modeLabel) {
                    const labelSpan = matchedOpt.querySelector("span");
                    modeLabel.textContent = labelSpan ? labelSpan.textContent : matchedOpt.textContent.trim();
                }
                modeOptions.forEach((item) => item.classList.toggle("active", item === matchedOpt));
            }
        };

        modeDropdown?.addEventListener("pointerdown", (e) => e.stopPropagation());

        modeBtn?.addEventListener("click", () => {
            if (!modeMenu) return;
            const willOpen = modeMenu.hidden;
            modeMenu.hidden = !willOpen;
            modeBtn.setAttribute("aria-expanded", String(willOpen));
        });

        modeOptions.forEach((opt) => {
            opt.addEventListener("click", () => {
                this.setPlaylistVisible(opt.dataset.wmpView === "playlist");
                closeModeMenu();
            });
        });

        registerDismissiblePopup({
            isOpen: () => Boolean(modeMenu && !modeMenu.hidden),
            containsTarget: (target) => Boolean(modeDropdown?.contains(target)),
            onClose: closeModeMenu
        });
    }

    collectTracksFromMusicFolder() {
        return listFilesInFolder(MUSIC_FOLDER_PATH, (name, value) => (
            isAudioFile(name) && Boolean(extractYouTubeId(value.content))
        )).map((item) => ({
            name: item.name,
            url: item.node.content,
            videoId: extractYouTubeId(item.node.content),
            pathString: item.pathString
        }));
    }

    renderPlaylist() {
        if (!this.playlistEl) return;
        this.playlistEl.textContent = "";
        for (const track of this.playlistTracks) {
            const item = document.createElement("button");
            item.type = "button";
            item.className = "xp-reset-btn wmp-playlist-item";
            if (this.currentTrack && track.pathString.toLowerCase() === this.currentTrack.pathString.toLowerCase()) {
                item.classList.add("active");
            }
            item.textContent = track.name;
            item.title = track.name;
            item.addEventListener("click", () => {
                this.noteManualTrackSelection(track.pathString);
                this.playTrackPath(track.pathString);
            });
            this.playlistEl.appendChild(item);
        }
    }

    updatePlayButtonUI(playing) {
        this.isPlaying = playing;
        if (!this.playBtnEl) return;
        this.playBtnEl.classList.toggle("is-playing", playing);
        this.playBtnEl.title = playing ? "Pause" : "Play";
        this.playBtnEl.setAttribute("aria-label", playing ? "Pause" : "Play");
    }

    updateVolumeFillUI() {
        if (!this.volumeWrapEl) return;
        const clamped = Math.max(0, Math.min(100, this.currentVolume));
        let clipExpr = "0px";
        if (!this.isMuted && clamped > 0) {
            clipExpr = clamped >= 100 ? "100%" : `${(4.5 + 57 * (clamped / 100)).toFixed(2)}px`;
        }
        this.volumeWrapEl.style.setProperty("--wmp-vol", clipExpr);
    }

    updateMuteButtonUI(muted) {
        this.isMuted = muted;
        if (!this.muteBtnEl) return;
        this.muteBtnEl.classList.toggle("active", muted);
        this.muteBtnEl.setAttribute("aria-pressed", String(muted));
        this.muteBtnEl.title = muted ? "Sound" : "Mute";
        this.muteBtnEl.setAttribute("aria-label", muted ? "Sound" : "Mute");
        this.updateVolumeFillUI();
    }

    updateShuffleButtonUI() {
        if (!this.shuffleBtnEl) return;
        this.shuffleBtnEl.classList.toggle("active", this.isShuffled);
        this.shuffleBtnEl.setAttribute("aria-pressed", String(this.isShuffled));
        this.shuffleBtnEl.title = this.isShuffled ? "Shuffle On" : "Shuffle";
        this.shuffleBtnEl.setAttribute("aria-label", this.isShuffled ? "Shuffle On" : "Shuffle");
    }

    getTrackArtist(filename) {
        if (!filename) return "";
        const base = filename.replace(/\.[^.]+$/, "");
        const idx = base.lastIndexOf(" - ");
        return idx === -1 ? "" : base.slice(idx + 3).trim().toLowerCase();
    }

    recordRecentPlay(pathString) {
        if (!pathString) return;
        const lower = pathString.toLowerCase();
        this.recentPlays = this.recentPlays.filter((p) => p.toLowerCase() !== lower);
        this.recentPlays.push(pathString);
        if (this.recentPlays.length > 20) this.recentPlays.shift();
    }

    setShuffle(enabled) {
        this.isShuffled = Boolean(enabled);
        this.shuffleOrder = [];
        this.shuffleIndex = -1;
        if (this.isShuffled && this.currentTrack) {
            this.shuffleOrder = this.buildShuffleOrder(this.currentTrack.pathString, true);
            this.shuffleIndex = 0;
        }
        this.updateShuffleButtonUI();
    }

    shuffleItems(items) {
        const shuffled = [...items];
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
    }

    scoreShuffleCandidate(tracks, previousArtist = "") {
        let score = 0;
        const recentCount = this.recentPlays.length;

        for (let i = 0; i < tracks.length; i++) {
            const artist = this.getTrackArtist(tracks[i].name);
            if (artist) {
                const prev1 = i === 0 ? previousArtist : this.getTrackArtist(tracks[i - 1].name);
                const prev2 = i >= 2 ? this.getTrackArtist(tracks[i - 2].name) : "";
                if (artist === prev1) score -= 10;
                if (artist === prev2) score -= 3;
            }

            const recentIdx = this.recentPlays.findIndex(
                (p) => p.toLowerCase() === tracks[i].pathString.toLowerCase()
            );
            if (recentIdx !== -1) {
                const recencyWeight = (recentIdx + 1) / recentCount;
                const positionWeight = (tracks.length - i) / tracks.length;
                score -= recencyWeight * positionWeight * 8;
            }
        }
        return score;
    }

    buildShuffleOrder(anchorPath = null, includeAnchorFirst = false) {
        const anchorLower = anchorPath?.toLowerCase();
        const anchorTrack = anchorLower
            ? this.playlistTracks.find((t) => t.pathString.toLowerCase() === anchorLower)
            : null;
        const pool = anchorLower
            ? this.playlistTracks.filter((t) => t.pathString.toLowerCase() !== anchorLower)
            : [...this.playlistTracks];

        if (!pool.length) {
            return anchorTrack ? [anchorTrack.pathString] : [];
        }

        const prevArtist = anchorTrack ? this.getTrackArtist(anchorTrack.name) : "";
        let bestCandidate = null;
        let bestScore = -Infinity;

        for (let attempt = 0; attempt < 15; attempt++) {
            const candidate = this.shuffleItems(pool);
            const score = this.scoreShuffleCandidate(candidate, prevArtist);
            if (score > bestScore) {
                bestScore = score;
                bestCandidate = candidate;
            }
        }

        const paths = bestCandidate.map((t) => t.pathString);
        return includeAnchorFirst && anchorTrack ? [anchorTrack.pathString, ...paths] : paths;
    }

    nextShufflePath() {
        if (!this.playlistTracks.length) return null;

        if (!this.shuffleOrder.length) {
            this.shuffleOrder = this.buildShuffleOrder(this.currentTrack?.pathString, false);
            this.shuffleIndex = 0;
            return this.shuffleOrder[0] || this.playlistTracks[0].pathString;
        }

        if (this.shuffleIndex + 1 < this.shuffleOrder.length) {
            this.shuffleIndex += 1;
            return this.shuffleOrder[this.shuffleIndex];
        }

        this.shuffleOrder = this.buildShuffleOrder(this.currentTrack?.pathString, false);
        this.shuffleIndex = 0;
        return this.shuffleOrder[0] || this.currentTrack?.pathString || this.playlistTracks[0].pathString;
    }

    previousShufflePath() {
        if (!this.shuffleOrder.length || this.shuffleIndex <= 0) return null;
        this.shuffleIndex -= 1;
        return this.shuffleOrder[this.shuffleIndex];
    }

    noteManualTrackSelection(pathString) {
        if (!this.isShuffled || !pathString) return;
        const idx = this.shuffleOrder.findIndex(
            (p) => p.toLowerCase() === pathString.toLowerCase()
        );
        if (idx !== -1) {
            this.shuffleIndex = idx;
        } else {
            this.shuffleOrder = this.buildShuffleOrder(pathString, true);
            this.shuffleIndex = 0;
        }
    }

    getSequentialTrackPath(pathString, delta) {
        if (!this.playlistTracks.length || !pathString) return null;
        const idx = this.playlistTracks.findIndex(
            (track) => track.pathString.toLowerCase() === pathString.toLowerCase()
        );
        if (idx === -1) return this.playlistTracks[0].pathString;
        const nextIdx = (idx + delta + this.playlistTracks.length) % this.playlistTracks.length;
        return this.playlistTracks[nextIdx].pathString;
    }

    updateStatusUI(stateLabel, glyphHtml) {
        if (this.statusGlyphEl) {
            this.statusGlyphEl.innerHTML = glyphHtml;
        }
        if (this.statusTextEl) {
            this.statusTextEl.textContent = stateLabel;
        }
    }

    setStoppedScreen(stopped) {
        this.isStopped = stopped;
        if (this.hostEl) {
            this.hostEl.hidden = stopped;
        }
        if (this.stoppedTitleEl) {
            this.stoppedTitleEl.hidden = !stopped;
            this.stoppedTitleEl.textContent = this.currentTrack ? this.currentTrack.name : "";
        }
        if (stopped) {
            this.updatePlayButtonUI(false);
            this.updateStatusUI("Stopped", "&#9632;");
            if (this.seekEl) this.seekEl.value = "0";
            this.updateSeekFillUI();
            if (this.trackTimeEl) this.trackTimeEl.textContent = formatTime(0);
        }
    }

    stopProgressPolling() {
        if (this.progressTimer) {
            clearInterval(this.progressTimer);
            this.progressTimer = null;
        }
    }

    updateSeekFillUI() {
        if (!this.seekWrapEl || !this.seekEl) return;
        const max = Number(this.seekEl.max) || 0;
        const val = Number(this.seekEl.value) || 0;
        if (max <= 0 || val <= 0) {
            this.seekWrapEl.style.setProperty("--wmp-seek", "0px");
            return;
        }
        const ratio = Math.max(0, Math.min(1, val / max));
        const widthExpr = ratio >= 1 ? "100%" : `calc(18.5px + (100% - 37px) * ${ratio})`;
        this.seekWrapEl.style.setProperty("--wmp-seek", widthExpr);
    }

    syncProgress() {
        if (!this.ytPlayer || !this.ytReady || this.isSeeking || this.isStopped) return;
        if (typeof this.ytPlayer.getCurrentTime !== "function") return;
        const current = this.ytPlayer.getCurrentTime() || 0;
        const duration = this.ytPlayer.getDuration() || 0;
        if (this.seekEl && duration > 0) {
            this.seekEl.max = String(Math.floor(duration));
            this.seekEl.value = String(Math.min(duration, Math.floor(current)));
            this.updateSeekFillUI();
        }
        if (this.trackTimeEl) {
            this.trackTimeEl.textContent = formatTime(current);
        }
    }

    startProgressPolling() {
        this.stopProgressPolling();
        this.syncProgress();
        this.progressTimer = setInterval(() => this.syncProgress(), 250);
    }

    loadYouTubeApi() {
        if (window.YT?.Player) {
            return Promise.resolve(window.YT);
        }
        if (this.ytApiPromise) {
            return this.ytApiPromise;
        }
        this.ytApiPromise = new Promise((resolve, reject) => {
            const previous = window.onYouTubeIframeAPIReady;
            window.onYouTubeIframeAPIReady = () => {
                if (typeof previous === "function") {
                    previous();
                }
                resolve(window.YT);
            };
            const script = document.createElement("script");
            script.src = "https://www.youtube.com/iframe_api";
            script.onerror = () => {
                this.ytApiPromise = null;
                reject(new Error("Failed to load YouTube IFrame API"));
            };
            document.head.appendChild(script);
        });
        return this.ytApiPromise;
    }

    destroyPlayer() {
        this.stopProgressPolling();
        this.ytReady = false;
        this.pendingLoad = null;
        if (this.ytPlayer && typeof this.ytPlayer.destroy === "function") {
            try {
                this.ytPlayer.destroy();
            } catch {
                // Ignore errors if the YouTube player is already gone
            }
        }
        this.ytPlayer = null;
        if (this.screenEl && !document.getElementById("wmp-yt-host")) {
            const freshHost = document.createElement("div");
            freshHost.id = "wmp-yt-host";
            freshHost.className = "wmp-frame-host";
            this.screenEl.appendChild(freshHost);
            this.hostEl = freshHost;
        } else if (this.hostEl) {
            this.hostEl.textContent = "";
        }
    }

    resetSession() {
        this.destroyPlayer();
        this.currentTrack = null;
        this.shuffleOrder = [];
        this.shuffleIndex = -1;
        this.recentPlays = [];
        this.setStoppedScreen(true);
        this.updateStatusUI("Ready", "&#9632;");
        if (this.trackTimeEl) {
            this.trackTimeEl.textContent = formatTime(0);
        }
        if (this.seekEl) {
            this.seekEl.max = "100";
            this.seekEl.value = "0";
        }
    }

    loadFallbackIframe(videoId, autoplay) {
        if (!this.hostEl) return;
        this.hostEl.textContent = "";
        const iframe = document.createElement("iframe");
        const params = new URLSearchParams({ rel: "0" });
        if (autoplay) params.set("autoplay", "1");
        iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
        iframe.title = "Windows Media Player";
        iframe.allow = "autoplay; encrypted-media; picture-in-picture";
        iframe.allowFullscreen = true;
        this.hostEl.appendChild(iframe);
    }

    setMasterAudio({ volume, muted } = {}) {
        if (typeof volume === "number" && !Number.isNaN(volume)) {
            this.masterVolume = Math.max(0, Math.min(1, volume));
        }
        if (typeof muted === "boolean") {
            this.masterMuted = muted;
        }
        this.applyAudioSettings();
    }

    applyAudioSettings() {
        if (!this.ytPlayer || !this.ytReady) return;
        if (typeof this.ytPlayer.setVolume === "function") {
            this.ytPlayer.setVolume(Math.round(this.currentVolume * this.masterVolume));
        }
        if (this.isMuted || this.masterMuted) {
            this.ytPlayer.mute?.();
        } else {
            this.ytPlayer.unMute?.();
        }
    }

    getTrackLabel() {
        return this.currentTrack ? this.currentTrack.name.replace(/\.[^.]+$/, "") : "Ready";
    }

    loadOrCueVideo(videoId, autoplay) {
        if (autoplay) {
            this.ytPlayer.loadVideoById(videoId);
        } else {
            this.ytPlayer.cueVideoById(videoId);
        }
    }

    playVideoWithPlayer(videoId, autoplay) {
        if (!this.hostEl) return;
        this.setStoppedScreen(false);
        this.updateStatusUI(this.getTrackLabel(), "&#9654;");

        if (this.ytPlayer && this.ytReady) {
            this.loadOrCueVideo(videoId, autoplay);
            return;
        }

        this.pendingLoad = { videoId, autoplay };
        if (this.ytPlayer) {
            return;
        }

        this.loadYouTubeApi().then((YT) => {
            if (this.isStopped || !this.pendingLoad || this.ytPlayer) return;
            const targetLoad = this.pendingLoad;
            this.pendingLoad = null;

            const playerVars = {
                rel: 0,
                modestbranding: 1,
                playsinline: 1,
                autoplay: targetLoad.autoplay ? 1 : 0
            };
            if (window.location.protocol.startsWith("http")) {
                playerVars.origin = window.location.origin;
            }

            this.ytPlayer = new YT.Player(this.hostEl.id, {
                width: "100%",
                height: "100%",
                videoId: targetLoad.videoId,
                playerVars,
                events: {
                    onReady: () => {
                        this.ytReady = true;
                        this.hostEl = document.getElementById("wmp-yt-host") || this.screenEl?.querySelector("iframe");
                        this.applyAudioSettings();
                        if (this.pendingLoad) {
                            const next = this.pendingLoad;
                            this.pendingLoad = null;
                            this.loadOrCueVideo(next.videoId, next.autoplay);
                        } else if (targetLoad.autoplay) {
                            this.ytPlayer.playVideo?.();
                        }
                        this.syncProgress();
                    },
                    onStateChange: (event) => {
                        const label = this.getTrackLabel();
                        if (event.data === YT.PlayerState.PLAYING) {
                            this.updatePlayButtonUI(true);
                            this.updateStatusUI(label, "&#9654;");
                            this.startProgressPolling();
                        } else if (event.data === YT.PlayerState.PAUSED) {
                            this.updatePlayButtonUI(false);
                            this.updateStatusUI(`Paused: ${label}`, "&#10074;&#10074;");
                            this.stopProgressPolling();
                            this.syncProgress();
                        } else if (event.data === YT.PlayerState.BUFFERING) {
                            this.updateStatusUI(`Buffering: ${label}`, "&#9654;");
                        } else if (event.data === YT.PlayerState.ENDED) {
                            this.updatePlayButtonUI(false);
                            this.stopProgressPolling();
                            this.stepTrack(1);
                        }
                    }
                }
            });
        }).catch(() => {
            if (!this.isStopped && this.currentTrack) {
                this.loadFallbackIframe(this.currentTrack.videoId, autoplay);
            }
        });
    }

    stepTrack(delta) {
        if (!this.playlistTracks.length || !this.currentTrack) return;

        let trackPath;
        if (this.isShuffled) {
            trackPath = delta > 0
                ? this.nextShufflePath()
                : (this.previousShufflePath() || this.currentTrack.pathString);
        } else {
            trackPath = this.getSequentialTrackPath(this.currentTrack.pathString, delta);
        }

        if (trackPath) {
            this.playTrackPath(trackPath);
        }
    }

    playTrackPath(trackPath, { autoplay = true } = {}) {
        const track = resolveTrackTarget(trackPath);
        if (track) this.loadTrack({ track, autoplay });
    }

    loadTrack({ track = null, autoplay = Boolean(track) } = {}) {
        this.playlistTracks = this.collectTracksFromMusicFolder();

        if (!track) {
            this.renderPlaylist();
            this.setTitle("Windows Media Player");
            if (!this.currentTrack) {
                this.setStoppedScreen(true);
                this.updateStatusUI("Ready", "&#9632;");
            }
            return;
        }

        this.currentTrack = track;
        this.recordRecentPlay(track.pathString);

        if (!this.playlistTracks.some((t) => t.pathString.toLowerCase() === track.pathString.toLowerCase())) {
            this.playlistTracks.unshift(this.currentTrack);
        }

        this.renderPlaylist();
        this.setTitle("Windows Media Player");
        this.playVideoWithPlayer(track.videoId, autoplay);
    }
}

export function defineMediaPlayer() {
    define({
        id: "media-player",
        create: () => new MediaPlayerApp(),
        activate: (instance, input = {}) => instance.loadTrack(input),
        onSessionReset: (instance) => instance.resetSession(),
        closeBehavior: "hide"
    });
}

export function openMediaPlayer({ trackPath = null, autoplay = Boolean(trackPath) } = {}) {
    const track = trackPath ? resolveTrackTarget(trackPath) : null;
    if (trackPath && !track) return null;
    return open("media-player", { track, autoplay });
}
