package com.reyansh.musify;

import android.app.*;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import androidx.media3.common.Player;

/** User-enabled, bounded overlay. Only the pill itself receives touches. */
public final class IslandService extends Service {
    static final String STORE = "device_island";
    static final int DEFAULT_Y = 10;
    static final String STOP = "disable";
    static IslandService running;
    static boolean mainVisible;
    private WindowManager wm;
    private LinearLayout pill;
    private WindowManager.LayoutParams window;
    private TextView title, details;
    private Button play, back, next;
    private SeekBar seek;
    private LinearLayout queue;
    private boolean expanded, dragging, showQueue;
    private String queueSignature;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable update = new Runnable() {
        @Override public void run() { if (expanded && pill != null) { refresh(); handler.postDelayed(this, 600); } }
    };
    private final BroadcastReceiver display = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent intent) { redraw(); }
    };
    static void sync(Context c) {
        boolean enabled = c.getSharedPreferences(STORE,0).getBoolean("enabled",false);
        if (!enabled || !Settings.canDrawOverlays(c)) {
            if (running != null) c.stopService(new Intent(c,IslandService.class));
        } else if (running != null) running.redraw();
        else if (mainVisible) {
            Intent i = new Intent(c,IslandService.class);
            androidx.core.content.ContextCompat.startForegroundService(c,i);
        }
    }
    @Override public void onCreate() {
        super.onCreate();
        running=this;
        wm=getSystemService(WindowManager.class);
        IntentFilter filter=new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        androidx.core.content.ContextCompat.registerReceiver(this,display,filter,androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        if (intent!=null && STOP.equals(intent.getAction())) getSharedPreferences(STORE,0).edit().putBoolean("enabled",false).apply();
        NotificationManager nm=getSystemService(NotificationManager.class);
        String channel="musify_island";
        if (Build.VERSION.SDK_INT>=26) nm.createNotificationChannel(new NotificationChannel(channel,"Floating notch",NotificationManager.IMPORTANCE_LOW));
        PendingIntent disable=PendingIntent.getService(this,4,new Intent(this,IslandService.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notice=new androidx.core.app.NotificationCompat.Builder(this,channel).setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("Musify notch").setContentText("Controls over other apps").setOngoing(true).setSilent(true)
            .setContentIntent(PendingIntent.getActivity(this,5,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT))
            .addAction(0,"Turn off notch",disable).build();
        startForeground(8124,notice);
        if (!getSharedPreferences(STORE,0).getBoolean("enabled",false) || !Settings.canDrawOverlays(this)) { stopSelf(); return START_NOT_STICKY; }
        redraw();
        return START_STICKY;
    }
    private int dp(float n) { return Math.round(getResources().getDisplayMetrics().density*n); }
    static float verticalPosition(android.content.SharedPreferences prefs) {
        return prefs.getFloat("yPercent", prefs.getInt("y", DEFAULT_Y));
    }
    private int pref(String key,int fallback) { return getSharedPreferences(STORE,0).getInt(key,fallback); }
    private void remove() {
        handler.removeCallbacks(update);
        if(pill!=null && pill.isAttachedToWindow()) wm.removeViewImmediate(pill);
        pill=null; queueSignature=null; dragging=false;
    }
    private void redraw() {
        remove();
        if(!Settings.canDrawOverlays(this)) { stopSelf(); return; }
        if(mainVisible || getSystemService(KeyguardManager.class).isKeyguardLocked() || !getSystemService(PowerManager.class).isInteractive()) {
            expanded=false; showQueue=false; return;
        }
        int sw=getResources().getDisplayMetrics().widthPixels, sh=getResources().getDisplayMetrics().heightPixels;
        if(Build.VERSION.SDK_INT>=30) {
            WindowMetrics metrics=wm.getCurrentWindowMetrics();
            android.graphics.Insets bars=metrics.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            sw=metrics.getBounds().width()-bars.left-bars.right; sh=metrics.getBounds().height()-bars.top-bars.bottom;
        }
        int width=Math.min(sw,dp((expanded?320:124)*pref("width",100)/100f));
        int height=expanded?Math.min(sh,dp(Math.max(showQueue?360:270,(showQueue?360:270)*pref("height",100)/100f))):Math.min(sh,dp(48*pref("height",100)/100f));
        int type=Build.VERSION.SDK_INT>=26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        window=new WindowManager.LayoutParams(width,height,type,(expanded?WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH:WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE) | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,PixelFormat.TRANSLUCENT);
        window.gravity=Gravity.TOP|Gravity.LEFT;
        window.x=Math.max(0,(sw-width)*pref("x",50)/100);
        // Offsets start at the system-fitted content frame.
        if (Build.VERSION.SDK_INT >= 30) {
            window.setFitInsetsTypes(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            window.setFitInsetsIgnoringVisibility(true);
        }
        window.y=Math.max(0,Math.round((sh-height)*verticalPosition(getSharedPreferences(STORE,0))/100f));
        window.softInputMode=WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN;
        window.setTitle("Musify floating notch");
        pill=new LinearLayout(this);
        pill.setOrientation(LinearLayout.VERTICAL);
        pill.setGravity(Gravity.CENTER);
        GradientDrawable surface=new GradientDrawable(); surface.setColor(Color.BLACK); surface.setCornerRadius(dp(expanded?24:48));
        if(expanded) surface.setStroke(dp(1),Color.rgb(45,45,45));
        pill.setBackground(surface);
        if(!expanded) {
            title=text("Musify",15); pill.addView(title);
            pill.setContentDescription("Expand Musify controls");
            pill.setOnClickListener(v->{ expanded=true; redraw(); });
            Player p=player();
            if(p!=null && p.getMediaMetadata().title!=null) title.setText(p.getMediaMetadata().title);
        } else {
            pill.setPadding(dp(8),dp(4),dp(8),dp(4));
            title=text("Musify",15); details=text("",12);
            pill.addView(title); pill.addView(details);
            seek=new SeekBar(this); seek.setMax(1000); seek.setContentDescription("Track position");
            pill.addView(seek,new LinearLayout.LayoutParams(-1,dp(42)));
            seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                public void onStartTrackingTouch(SeekBar b){dragging=true;}
                public void onProgressChanged(SeekBar b,int v,boolean user){}
                public void onStopTrackingTouch(SeekBar b){Player p=player(); if(p!=null && p.getDuration()>0) p.seekTo(p.getDuration()*b.getProgress()/1000); dragging=false;}
            });
            LinearLayout search=row();
            EditText query=new EditText(this);
            query.setSingleLine(true); query.setTextSize(14); query.setTextColor(Color.WHITE); query.setHintTextColor(Color.LTGRAY);
            query.setHint("Search Musify"); query.setContentDescription("Song or artist");
            query.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(200)});
            query.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
            search.addView(query,new LinearLayout.LayoutParams(0,-1,2));
            Runnable submit=()->{
                String term=query.getText().toString().trim();
                if(term.isEmpty())return;
                expanded=false;showQueue=false;redraw();
                android.net.Uri uri = new android.net.Uri.Builder().scheme("musify").authority("search")
                    .appendQueryParameter("q",term).build();
                startActivity(new Intent(Intent.ACTION_VIEW,uri,this,MainActivity.class)
                    .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP));
            };
            button(search,"Search","Search Musify for this song",submit);
            query.setOnEditorActionListener((v,id,event)->{if(id==android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH){submit.run();return true;}return false;});
            pill.setFocusableInTouchMode(true); pill.requestFocus();
            pill.setOnTouchListener((v,event)->{
                if(event.getAction()==MotionEvent.ACTION_OUTSIDE){expanded=false;showQueue=false;redraw();return true;}return false;
            });
            LinearLayout transport=row();
            back=button(transport,"‹","Previous track",()->{Player p=player();if(p!=null)p.seekToPrevious();});
            play=button(transport,"▶","Play",()->{Player p=player();if(p!=null){if(p.getPlayWhenReady())p.pause();else p.play();}});
            next=button(transport,"›","Next track",()->{Player p=player();if(p!=null)p.seekToNextMediaItem();});
            LinearLayout actions=row();
            button(actions,"Musify","Open Musify",()->launch());
            button(actions,"Queue","Show queue",()->{showQueue=!showQueue;redraw();});
            button(actions,"⌃","Collapse notch",()->{expanded=false;showQueue=false;redraw();});
            if(showQueue) {
                ScrollView scroll=new ScrollView(this);queue=new LinearLayout(this);queue.setOrientation(LinearLayout.VERTICAL);scroll.addView(queue);
                pill.addView(scroll,new LinearLayout.LayoutParams(-1,dp(90)));
            }
            update.run();
        }
        try { wm.addView(pill,window); }
        catch (SecurityException | WindowManager.BadTokenException denied) { remove(); stopSelf(); }
    }
    static void playbackChanged() {
        IslandService s=running;
        if(s==null || s.pill==null) return;
        if(!s.expanded) {
            Player p=s.player();
            s.title.setText(p!=null && p.getMediaMetadata().title!=null?p.getMediaMetadata().title:"Musify");
        } else s.refresh();
    }
    private Player player() {
        MusifyPlaybackService service=MusifyPlaybackService.active;
        return service!=null && service.player!=null && service.player.getMediaItemCount()>0 ? service.player : null;
    }
    private void refresh() {
        Player p=player();
        boolean playing=p!=null && p.getPlayWhenReady();
        title.setText(p!=null && p.getMediaMetadata().title!=null?p.getMediaMetadata().title:"Musify");
        details.setText(p!=null?p.getMediaMetadata().artist:"Open Musify to choose a track");
        play.setText(playing?"Ⅱ":"▶"); play.setContentDescription(playing?"Pause":"Play"); play.setEnabled(p!=null);
        back.setEnabled(p!=null && p.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS));
        next.setEnabled(p!=null && p.hasNextMediaItem());
        seek.setEnabled(p!=null && p.getDuration()>0 && p.isCurrentMediaItemSeekable());
        if(!dragging) seek.setProgress(p!=null && p.getDuration()>0?(int)(1000*p.getCurrentPosition()/p.getDuration()):0);
        if(showQueue) {
            StringBuilder key=new StringBuilder();
            if(p!=null) for(int i=0;i<p.getMediaItemCount();i++) key.append(i).append(':').append(p.getMediaItemAt(i).mediaMetadata.title).append(';');
            if(!key.toString().equals(queueSignature)) {
                queueSignature=key.toString();queue.removeAllViews();
                if(p==null) queue.addView(text("Queue is empty",13));
                else for(int i=0;i<p.getMediaItemCount();i++) {
                    int index=i; TextView item=text(String.valueOf(p.getMediaItemAt(i).mediaMetadata.title),14);
                    item.setMinHeight(dp(44));queue.addView(item);
                    item.setOnClickListener(v->{Player current=player();if(current!=null && index<current.getMediaItemCount()){current.seekTo(index,0);current.play();}});
                }
            }
        }
    }
    private TextView text(String s,int size) {
        TextView v=new TextView(this);v.setText(s);v.setTextColor(Color.WHITE);v.setTextSize(size);
        v.setSingleLine();v.setEllipsize(android.text.TextUtils.TruncateAt.END);v.setGravity(Gravity.CENTER);return v;
    }
    private LinearLayout row() { LinearLayout r=new LinearLayout(this);pill.addView(r,new LinearLayout.LayoutParams(-1,dp(46)));return r; }
    private Button button(LinearLayout row,String s,String label,Runnable action) {
        Button b=new Button(this, null,android.R.attr.borderlessButtonStyle); b.setAllCaps(false); b.setTextColor(Color.WHITE); b.setTextSize(15); b.setPadding(0,0,0,0);
        b.setText(s);b.setContentDescription(label);b.setOnClickListener(v->action.run());row.addView(b,new LinearLayout.LayoutParams(0,-1,1));return b;
    }
    private void launch(){startActivity(new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP));}
    @Override public void onConfigurationChanged(Configuration c){super.onConfigurationChanged(c);redraw();}
    @Override public void onDestroy(){unregisterReceiver(display);remove();running=null;stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
    @Override public IBinder onBind(Intent intent){return null;}
}
