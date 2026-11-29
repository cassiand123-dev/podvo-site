// The page for a shared Podvo link, https://podvo.co.uk/show#feed=<feed address>, with
// &episode=<the episode's audio address> for an episode, or
// #playlist=<name>&f=<feed address>&f=...&e=<episodes> for a playlist. Read show.html's
// comment first. This script never sends any of it anywhere: it only hands the names to
// Podvo on the same phone, or copies a channel's feed address for another podcast app.
(function () {
  "use strict";

  var APP = "com.podplay.app";
  var PLAY = "https://play.google.com/store/apps/details?id=" + APP;

  function byId(id) {
    return document.getElementById(id);
  }

  // "a=1&b=2" into { a: "1", b: "2" }, the way Podvo's own parser reads it. A playlist
  // names a feed several times over, so every value of a name is also kept, in order, in
  // out.all[name].
  function readPairs(text) {
    var out = { all: {} };
    text.split("&").forEach(function (pair) {
      var cut = pair.indexOf("=");
      if (cut <= 0) return;
      try {
        var name = decodeURIComponent(pair.slice(0, cut));
        if (name === "all") return;
        var value = decodeURIComponent(pair.slice(cut + 1).replace(/\+/g, " "));
        out[name] = value;
        (out.all[name] = out.all[name] || []).push(value);
      } catch (e) {
        // A broken escape: skip the pair, as the app does.
      }
    });
    return out;
  }

  function isWebAddress(text) {
    return /^https?:\/\/\S+$/i.test(text);
  }

  // The shared channel (and episode), or null when the link names none. The app shares
  // them in the fragment; a hand-made link with ?feed= works too.
  function sharedChannel() {
    var fragment = readPairs(location.hash.replace(/^#/, ""));
    var query = readPairs(location.search.replace(/^\?/, ""));
    var source = fragment.feed ? fragment : query;
    var feed = (source.feed || "").trim();
    if (!isWebAddress(feed)) return null;
    var episode = (source.episode || "").trim();
    return { feed: feed, episode: episode, appMissing: fragment.app === "missing" };
  }

  var PLAYLIST_LIMIT = 100;
  var PLAYLIST_NAME_MAX = 120;

  // The shared playlist, or null when the link names none. Read as the app reads it
  // (sharedPlaylistLink in ShowShareLink.kt): each f is a channel's feed, and e lists the
  // episodes, dot-separated, each the number of its feed in base 36, a dash and a short
  // code of the episode's id (with ~ and a second code for some). An episode whose feed
  // the link does not name is left out, and a link with no episode left is no playlist.
  function sharedPlaylist() {
    var fragment = readPairs(location.hash.replace(/^#/, ""));
    var query = readPairs(location.search.replace(/^\?/, ""));
    var source = fragment.all.playlist ? fragment : query;
    if (!source.all.playlist) return null;
    var feeds = (source.all.f || []).map(function (feed) {
      return feed.trim();
    });
    var used = {};
    var channels = 0;
    var tokens = [];
    (source.all.e ? source.all.e[0] : "").split(".").forEach(function (token) {
      var parts = /^([0-9a-z]+)-([0-9a-z]{1,13})(~[0-9a-z]*)?$/i.exec(token);
      if (!parts || tokens.length >= PLAYLIST_LIMIT) return;
      var index = parseInt(parts[1], 36);
      if (!(index < feeds.length) || !isWebAddress(feeds[index])) return;
      if (!used[index]) {
        used[index] = true;
        channels++;
      }
      tokens.push(token);
    });
    if (!tokens.length) return null;
    var name = source.all.playlist[0].trim().slice(0, PLAYLIST_NAME_MAX) || "Shared playlist";
    return {
      name: name,
      feeds: feeds,
      tokens: tokens,
      channels: channels,
      appMissing: fragment.app === "missing"
    };
  }

  // What the link names, as the app shares it: feed and episode for a channel, and
  // playlist, every f and e for a playlist. The feeds stay in their places, used or not,
  // because an episode names its feed by its number.
  function linkPairs(shared) {
    if (shared.tokens) {
      return "playlist=" + encodeURIComponent(shared.name) +
        shared.feeds.map(function (feed) {
          return "&f=" + encodeURIComponent(feed);
        }).join("") +
        "&e=" + shared.tokens.join(".");
    }
    return "feed=" + encodeURIComponent(shared.feed) +
      (shared.episode ? "&episode=" + encodeURIComponent(shared.episode) : "");
  }

  function count(n, one) {
    return n + " " + one + (n === 1 ? "" : "s");
  }

  // An Android intent: link to podplay://show?feed=...&episode=..., which every Podvo
  // version opens (2.0.0 opens the episode's channel), or podplay://show?playlist=...
  // for a playlist. Without Podvo, Chrome follows the fallback: this page again, marked
  // app=missing.
  function handover(channel) {
    var back = location.origin + location.pathname + "#" + linkPairs(channel) + "&app=missing";
    return "intent://show?" + linkPairs(channel) +
      "#Intent;scheme=podplay;package=" + APP +
      ";S.browser_fallback_url=" + encodeURIComponent(back) + ";end";
  }

  var android = /Android/i.test(navigator.userAgent);
  var handedOver = false;

  function render() {
    var playlist = sharedPlaylist();
    var channel = playlist || sharedChannel();
    var open = byId("open");
    var play = byId("play");
    var title = byId("title");
    var lede = byId("lede");
    var canOpen = Boolean(channel && android && !channel.appMissing);

    // Google Play hands the referrer to the app it installs, so a fresh install opens what was
    // shared (the app's InstallReferral.kt) instead of starting from nothing. A playlist is
    // not passed on: the app reads no playlist from a referrer, so Google is told nothing.
    play.href = channel && !playlist ?
      PLAY + "&referrer=" + encodeURIComponent(linkPairs(channel)) : PLAY;

    open.hidden = !canOpen;
    open.classList.toggle("primary", canOpen);
    play.classList.toggle("primary", !canOpen);
    byId("after").hidden = !(channel && android && channel.appMissing);
    byId("other").hidden = !(channel && !playlist && !android);

    // A playlist's name, and how much is in it, under the heading.
    byId("what").hidden = !playlist;
    if (playlist) {
      byId("what-name").textContent = playlist.name;
      byId("what-count").textContent = count(playlist.tokens.length, "episode") +
        " from " + count(playlist.channels, "channel");
    }

    var thing = playlist ? "playlist" : channel && channel.episode ? "episode" : "channel";
    var shared = thing === "playlist" ? "Someone shared a playlist with you" :
      thing === "episode" ? "Someone shared an episode with you" :
      "Someone shared a podcast channel with you";
    if (!channel) {
      title.textContent = "Podvo";
      lede.textContent = "A simple podcast player for Android.";
    } else if (canOpen) {
      title.textContent = shared;
      lede.textContent = "Open it in Podvo, the podcast app for Android.";
      open.href = handover(channel);
    } else if (android) {
      title.textContent = "Get Podvo to hear this " + thing;
      lede.textContent = "Podvo is a podcast app for Android.";
      byId("after").textContent = "Once Podvo is installed, tap the link again and the " +
        thing + " opens in the app.";
    } else {
      title.textContent = shared;
      lede.textContent = "It opens in Podvo, a podcast app for Android phones.";
    }

    // Open Podvo straight away, once. A browser that refuses an app hand-over without a tap
    // leaves this page as it is, with the button to press.
    if (canOpen && !handedOver) {
      handedOver = true;
      location.replace(open.href);
    }
  }

  byId("copy").addEventListener("click", function () {
    var channel = sharedPlaylist() ? null : sharedChannel();
    if (!channel) return;
    var button = byId("copy");
    var showAddress = function () {
      byId("other").textContent = channel.feed;
    };
    if (!navigator.clipboard) {
      showAddress();
      return;
    }
    navigator.clipboard.writeText(channel.feed).then(function () {
      button.textContent = "Feed address copied";
    }, showAddress);
  });

  window.addEventListener("hashchange", render);
  render();

  // ---- The hero: a waveform behind the logo ---------------------------------------------

  // Bars tallest in the middle, behind the logo, and tapering out to the sides. Each one
  // breathes on its own tempo (show.css), so the band ripples instead of pumping as one.
  function buildWave() {
    var wave = byId("wave");
    var count = Math.max(24, Math.floor(wave.clientWidth / 10));
    // Bars stop short of the logo, so none sticks out from behind its corners.
    var clear = (byId("logo").getBoundingClientRect().width / 2 + 14) / wave.clientWidth;
    for (var i = 0; i < count; i++) {
      var x = i / (count - 1) - 0.5;
      var envelope = Math.exp(-(x * x) / 0.14);
      var texture = 0.45 + 0.55 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.63 + 0.4));
      var bar = document.createElement("span");
      if (Math.abs(x) < clear) bar.className = "gap";
      bar.style.height = Math.round(12 + 160 * envelope * texture) + "px";
      bar.style.animationDuration = (1.1 + ((i * 37) % 10) / 10) + "s";
      bar.style.animationDelay = -(((i * 53) % 17) / 10) + "s";
      wave.appendChild(bar);
    }
  }

  buildWave();
})();
