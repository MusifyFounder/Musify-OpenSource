export const mockAPI = `
window.ytInstances = [];
window.YT = { Player: class {
 constructor(mount, options) { this.options=options; this.time=0; this.state=-1; this.videoId=''; this.frame=document.createElement('iframe'); mount.replaceWith(this.frame); window.ytInstances.push(this); queueMicrotask(()=>options.events.onReady({target:this})); }
 setVolume(v){this.volume=v} setPlaybackRate(v){this.rate=v} setPlaybackQuality(v){this.quality=v} mute(){this.muted=true} unMute(){this.muted=false}
 isMuted(){return !!this.muted} getVideoData(){return{video_id:this.videoId}} getCurrentTime(){return this.time} getDuration(){return 120} getPlayerState(){return this.state}
 loadVideoById({videoId,startSeconds}){this.startedAt=performance.now();this.videoId=videoId;this.time=startSeconds||0;this.state=1;this.loads=(this.loads||0)+1;if(videoId==='zzzzzzzzzzz'){this.state=-1;queueMicrotask(()=>this.options.events.onError({data:150}));return;}queueMicrotask(()=>this.options.events.onStateChange({data:1}));}
 cueVideoById({videoId,startSeconds}){this.videoId=videoId;this.time=startSeconds||0;this.state=5}
 playVideo(){this.state=1;this.options.events.onStateChange({data:1})} pauseVideo(){this.state=2;this.options.events.onStateChange({data:2})}
 seekTo(v){this.time=v} destroy(){this.destroyed=true;this.frame.remove()}
}};`;