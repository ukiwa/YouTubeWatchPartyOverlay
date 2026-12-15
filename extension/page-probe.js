// YouTubeページ内（MAIN world）で動くスクリプト。
// プレイヤーAPIから再生状況を読み取り、拡張機能側（content.js）へ CustomEvent で渡す。
// 映像・音声データには触れない。
(() => {
  if (window.__wpoProbe) return;
  window.__wpoProbe = true;

  const EVENT_NAME = 'wpo:playback';
  const POLL_MS = 500;
  let lastContentPosition = 0;
  let lastVideoId = '';
  let boundVideo = null;

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const safe = (fn, fallback = null) => {
    try {
      const v = fn();
      return v === undefined ? fallback : v;
    } catch {
      return fallback;
    }
  };

  function getPlayer() {
    const p = document.getElementById('movie_player');
    return p && typeof p.getVideoData === 'function' ? p : null;
  }

  function scheduledStartOf(pr) {
    const slate = safe(
      () => pr.playabilityStatus.liveStreamability.liveStreamabilityRenderer.offlineSlate.liveStreamOfflineSlateRenderer
    );
    const s = slate && Number(slate.scheduledStartTime);
    if (s > 0) return s * 1000;
    const ts = safe(() => pr.microformat.playerMicroformatRenderer.liveBroadcastDetails.startTimestamp);
    const t = ts ? Date.parse(ts) : NaN;
    return Number.isFinite(t) ? t : null;
  }

  function collect() {
    const p = getPlayer();
    if (!p) return null;
    const vd = safe(() => p.getVideoData(), {}) || {};
    const videoId = vd.video_id || '';
    if (!videoId) return null;

    const prRaw = safe(() => p.getPlayerResponse());
    // SPA遷移直後は古い playerResponse が残っていることがあるので videoId を確認する
    const pr = prRaw && prRaw.videoDetails && prRaw.videoDetails.videoId === videoId ? prRaw : null;
    const det = pr ? pr.videoDetails : {};
    const ps = safe(() => p.getProgressState(), {}) || {};
    const video = p.querySelector('video.html5-main-video') || p.querySelector('video');

    if (videoId !== lastVideoId) {
      lastVideoId = videoId;
      lastContentPosition = 0;
    }

    const state = safe(() => p.getPlayerState(), -1);
    const isAd = p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting');
    const upcoming = !!det.isUpcoming;
    const isLive = !!(vd.isLive || det.isLive);
    const lengthSec = Number(det.lengthSeconds) || 0;
    const isPremiere = !!vd.isPremiere || ((isLive || upcoming) && det.isLiveContent === false);

    let kind = 'video';
    if (isPremiere) kind = 'premiere';
    else if (isLive || upcoming) kind = 'live';

    let status;
    if (upcoming && !isLive) status = 'upcoming';
    else if (isAd) status = 'ad';
    else if (state === 0) status = 'ended';
    else if (state === 3) status = 'buffering';
    else if (state === 1) status = 'playing';
    else if (state === 2) status = 'paused';
    else if (video && !video.paused && !video.ended) status = 'playing';
    else status = 'paused';

    const rate = num(safe(() => p.getPlaybackRate())) || (video && num(video.playbackRate)) || 1;
    const current = num(safe(() => p.getCurrentTime())) ?? (video ? num(video.currentTime) : null) ?? 0;
    const seekableStart = num(ps.seekableStart) ?? 0;
    const seekableEnd = num(ps.seekableEnd);
    const scheduledStart = pr ? scheduledStartOf(pr) : null;
    const pbStart = num(vd.progressBarStartPositionUtcTimeMillis);
    const pbEnd = num(vd.progressBarEndPositionUtcTimeMillis);

    let position = current;
    let duration = null;
    let timeSource = 'currentTime';

    if (kind === 'video') {
      duration = num(safe(() => p.getDuration())) || (video && num(video.duration)) || lengthSec || null;
    } else {
      // ライブ・プレミア公開：ライブの先頭からどれだけ遅れて見ているか
      const lag = seekableEnd != null ? Math.max(0, seekableEnd - current) : 0;
      const mediaNow = Date.now() - lag * 1000;
      if (vd.hasProgressBarBoundaries && pbStart) {
        position = (mediaNow - pbStart) / 1000;
        if (pbEnd && pbEnd > pbStart) duration = (pbEnd - pbStart) / 1000;
        timeSource = 'progressBarBoundaries';
      } else if (num(ps.airingStart) > 0) {
        const start = ps.airingStart > 1e11 ? ps.airingStart : ps.airingStart * 1000;
        position = (mediaNow - start) / 1000;
        if (num(ps.airingEnd) > ps.airingStart) duration = ps.airingEnd - ps.airingStart;
        timeSource = 'airing';
      } else if (kind === 'premiere' && scheduledStart && scheduledStart < Date.now()) {
        position = (mediaNow - scheduledStart) / 1000;
        timeSource = 'scheduledStart';
      } else {
        position = current - seekableStart;
        timeSource = 'seekable';
      }
      if (!duration && kind === 'premiere' && lengthSec > 0) duration = lengthSec;
    }

    if (status === 'ad') position = lastContentPosition;
    else lastContentPosition = position;

    return {
      videoId,
      title: vd.title || det.title || '',
      author: vd.author || det.author || '',
      kind,
      status,
      position,
      duration,
      rate,
      scheduledStart: status === 'upcoming' ? scheduledStart : null,
      focused: document.visibilityState === 'visible',
      label: (vd.title || '').slice(0, 80),
      debug: {
        timeSource,
        state,
        current,
        seekableStart,
        seekableEnd,
        lengthSec,
        isLive,
        isPremiere: !!vd.isPremiere,
        isLiveContent: det.isLiveContent,
        isUpcoming: upcoming,
        hasProgressBarBoundaries: !!vd.hasProgressBarBoundaries,
        pbStart,
        pbEnd,
        airingStart: num(ps.airingStart),
        airingEnd: num(ps.airingEnd),
        ingestionTime: num(ps.ingestionTime),
        videoDuration: video ? num(video.duration) : null,
        scheduledStart,
      },
    };
  }

  let lastEmit = 0;
  function emit() {
    lastEmit = Date.now();
    const data = collect();
    document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: JSON.stringify(data) }));
  }

  // 即時反映したいイベント
  const VIDEO_EVENTS = ['play', 'playing', 'pause', 'seeked', 'seeking', 'ratechange', 'loadedmetadata', 'durationchange', 'waiting', 'ended', 'emptied'];
  function onVideoEvent() {
    // 同じタイミングで複数のイベントが来るのでまとめる
    setTimeout(emit, 30);
  }
  function bindVideo() {
    const p = getPlayer();
    const v = p && (p.querySelector('video.html5-main-video') || p.querySelector('video'));
    if (v === boundVideo) return;
    if (boundVideo) VIDEO_EVENTS.forEach((e) => boundVideo.removeEventListener(e, onVideoEvent));
    boundVideo = v;
    if (v) VIDEO_EVENTS.forEach((e) => v.addEventListener(e, onVideoEvent));
  }

  document.addEventListener('yt-navigate-finish', () => setTimeout(emit, 300));
  document.addEventListener('visibilitychange', emit);
  setInterval(() => {
    bindVideo();
    if (Date.now() - lastEmit >= POLL_MS - 50) emit();
  }, POLL_MS);
  bindVideo();
  emit();
})();
