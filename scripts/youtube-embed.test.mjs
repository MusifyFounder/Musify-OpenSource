import test from'node:test';import assert from'node:assert/strict';import{youtubeEmbedHeaders,APP_REFERER,isYouTubePlayerRequest}from'../shared/youtubeEmbed.mjs';
test('embed identity fixes file origins without altering OAuth or internal YouTube CORS',()=>{
 const app={url:'https://www.youtube.com/embed/M7lc1UVf-VE',frame:{url:'file:///app/index.html'},requestHeaders:{Referer:'file:///app/index.html',Accept:'text/html'}};
 assert.deepEqual(youtubeEmbedHeaders(app),{Referer:APP_REFERER,Accept:'text/html'});assert.equal(app.requestHeaders.Referer,'file:///app/index.html');
 const internal={...app,url:'https://www.youtube.com/youtubei/v1/player',frame:{url:'https://www.youtube.com/embed/M7lc1UVf-VE'},requestHeaders:{Referer:'https://www.youtube.com/embed/M7lc1UVf-VE',Origin:'https://www.youtube.com'}};
 assert.deepEqual(youtubeEmbedHeaders(internal),internal.requestHeaders);
 const oauth={...app,url:'https://accounts.google.com/o/oauth2/v2/auth'};assert.deepEqual(youtubeEmbedHeaders(oauth),oauth.requestHeaders);
 assert.equal(isYouTubePlayerRequest({frame:{url:'https://ads.example.test',parent:{url:'https://www.youtube.com/embed/test'}}}),true);
 assert.equal(isYouTubePlayerRequest({frame:{url:'file:///app/index.html'}}),false);
});
