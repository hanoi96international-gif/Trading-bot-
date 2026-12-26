package de.aerobot.rebalancer;

import android.view.View;
import android.view.ViewGroup;

/**
 * What lies over what in the window of the app: its page at the bottom, the wallet browser over it, the lock screen over
 * both. A screen reader reaches only the uppermost one that can be seen. Main thread.
 */
final class Layers {
    static final int PAGE = 1;
    static final int BROWSER = 2;
    static final int LOCK = 3;

    private Layers() {}

    /** Says what a view of the window is; the start screen is none of them, it only passes. */
    static void mark(View view, int layer) {
        view.setTag(layer);
    }

    /** After one of them came, went or was hidden. */
    static void sort(ViewGroup window) {
        int top = 0;
        for (int i = 0; i < window.getChildCount(); i++) {
            View view = window.getChildAt(i);
            if (view.getVisibility() == View.VISIBLE) top = Math.max(top, layer(view));
        }
        for (int i = 0; i < window.getChildCount(); i++) {
            View view = window.getChildAt(i);
            int layer = layer(view);
            if (layer > 0) view.setImportantForAccessibility(layer < top
                    ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        }
    }

    private static int layer(View view) {
        return view.getTag() instanceof Integer ? (Integer) view.getTag() : 0;
    }
}
