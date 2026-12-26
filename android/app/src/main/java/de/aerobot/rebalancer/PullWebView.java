package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.content.Context;
import android.view.MotionEvent;
import android.webkit.WebView;

/**
 * WebView that notices when its page is pulled down although it stands at its top. Only the page itself knows that: many
 * DEXes scroll a part inside of it, and the WebView then stands at 0 all the time. What reaches it as "pulled too far"
 * ({@link #onOverScrolled}) is what no part of the page wanted.
 */
@SuppressLint("ViewConstructor")
final class PullWebView extends WebView {
    interface Pull {
        /** `part`: how far of the way to a reload (1 and more: far enough). */
        void pulled(float part);

        /** The finger is up, or the pull became something else (`reload` false). */
        void ended(boolean reload);
    }

    private final Pull pull;
    private final float way;
    private boolean touching;
    private boolean pulling;
    private float from;
    private float startX;
    private float startY;
    private float lastX;
    private float lastY;

    PullWebView(Context context, Pull pull) {
        super(context);
        this.pull = pull;
        way = 110 * context.getResources().getDisplayMetrics().density;
    }

    @Override
    protected void onOverScrolled(int scrollX, int scrollY, boolean clampedX, boolean clampedY) {
        super.onOverScrolled(scrollX, scrollY, clampedX, clampedY);
        // (down, not along: a list that is pushed sideways is no pull)
        boolean down = lastY - startY > 0 && lastY - startY > 2 * Math.abs(lastX - startX);
        if (!clampedY || scrollY > 0 || !touching || pulling || !down) return;
        pulling = true;
        from = lastY;
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                touching = true;
                startX = lastX = event.getX();
                startY = lastY = event.getY();
                break;
            case MotionEvent.ACTION_MOVE:
                lastX = event.getX();
                lastY = event.getY();
                if (pulling) pull.pulled(Math.max(0, (lastY - from) / way));
                break;
            case MotionEvent.ACTION_UP:
                end((lastY - from) / way >= 1);
                break;
            case MotionEvent.ACTION_POINTER_DOWN: // two fingers make the page larger
            case MotionEvent.ACTION_CANCEL:
                end(false);
                break;
            default:
        }
        return super.dispatchTouchEvent(event);
    }

    private void end(boolean reload) {
        touching = false;
        if (!pulling) return;
        pulling = false;
        pull.ended(reload);
    }
}
