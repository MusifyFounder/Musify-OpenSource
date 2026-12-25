// Apply the existing persistent graph at the playback boundary, before media.play().
export function needsDirectAudio(state, preferences, spatial = false) {
  return !!(spatial || preferences.eqEnabled || preferences.crossfade > 0 || state.isEnabled &&
    (state.presetName !== 'Flat / Studio' || state.preamp !== 1 || state.filterType !== 'allpass' || state.bass !== 0 || state.mid !== 0 || state.treble !== 0 || state.air !== 0 || state.reverbWet > 0 || state.echoWet > 0 || state.distortion > 0 || state.playbackRate !== 1));
}
export function applyAudioState(nodes, state, equalizer, ducked = false, smooth = false) {
  if (!nodes) return;
  const { ctx } = nodes, now = ctx.currentTime, enabled = state.isEnabled;
  nodes.prepareEffects?.(state);
  const gain = (parameter, value) => {
    if (!parameter) return;
    parameter.cancelScheduledValues(now);
    if (smooth && parameter.setTargetAtTime) parameter.setTargetAtTime(value, now, .008);
    else parameter.setValueAtTime(value, now);
  };
  gain(nodes.preamp?.gain, enabled ? state.preamp ?? 1 : 1);
  for (const name of ['bass', 'mid', 'treble', 'air']) gain(nodes[name]?.gain, enabled ? state[name] || 0 : 0);
  nodes.eqBands?.forEach((node, i) => gain(node.gain, equalizer.eqEnabled ? equalizer.equalizer[i] || 0 : 0));
  const wet = enabled ? state.reverbWet || 0 : 0;
  gain(nodes.dryGain?.gain, 1 - wet * .4); gain(nodes.wetGain?.gain, wet);
  gain(nodes.echoGain?.gain, enabled ? state.echoWet || 0 : 0);
  gain(nodes.delayNode?.delayTime, state.echoTime ?? .25);
  gain(nodes.feedbackGain?.gain, Math.max(0, Math.min(.85, state.echoFeedback ?? .35)));
  gain(nodes.masterFx?.gain, ducked ? .1 : 1); gain(nodes.inputGain?.gain, 1);
  if (nodes.specialFilter) {
    nodes.specialFilter.type = enabled ? state.filterType || 'allpass' : 'allpass';
    gain(nodes.specialFilter.frequency, state.filterFreq || 1000);
    gain(nodes.specialFilter.Q, state.filterQ || 1);
  }
}

// Read settings again after resume: presets can change while the context wakes.
export async function prepareAudioPlayback({ audio, nodes, snapshot, isCurrent = () => true }) {
  const check = () => { if (!isCurrent()) throw new DOMException('Playback superseded', 'AbortError'); };
  check();
  let settings = snapshot();
  const required = needsDirectAudio(settings.fx, settings.eq, settings.spatial);
  if (required && !nodes) throw Error('Audio processing is unavailable on this device. Your selected effects are saved.');
  if (nodes) {
    if (nodes.ctx.state === 'closed') throw Error('The audio engine is closed. Reload Musify to recover.');
    if (nodes.ctx.state !== 'running') await nodes.ctx.resume();
    check(); settings = snapshot();
    applyAudioState(nodes, settings.fx, settings.eq, settings.ducked);
    if (nodes.ctx.state !== 'running') throw Error('Tap Play to resume the audio engine.');
  }
  check();
  audio.volume = settings.volume;
  audio.playbackRate = settings.fx.isEnabled ? settings.fx.playbackRate || 1 : 1;
  audio.preservesPitch = !settings.fx.isEnabled || settings.fx.preservesPitch !== false;
  return settings;
}
