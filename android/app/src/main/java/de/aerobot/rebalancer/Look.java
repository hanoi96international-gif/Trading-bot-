package de.aerobot.rebalancer;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Colours and parts of the windows the app draws itself (the wallet browser): the look of the page (web/style.css). */
final class Look {
    static final int BACKGROUND = 0xFF080A13;
    static final int BAR = 0xFF10131D;
    static final int FIELD = 0xFF1D2230;
    static final int TEXT = 0xFFE8EAF0;
    static final int MUTED = 0xFF9AA3B2;
    static final int OFF = 0xFF4A5162;
    static final int WARNING = 0xFFFFB648;
    static final int GOOD = 0xFF35D29A;
    static final int BAD = 0xFFFF6B6B;
    static final int ACCENT = 0xFF4F8BFF;

    private Look() {}

    static LinearLayout bar(Activity activity) {
        LinearLayout bar = new LinearLayout(activity);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(BAR);
        bar.setPadding(dp(activity, 4), 0, dp(activity, 4), 0);
        return bar;
    }

    static ImageButton iconButton(Activity activity, int icon, String description, View.OnClickListener action) {
        ImageButton button = new ImageButton(activity);
        button.setImageResource(icon);
        button.setImageTintList(ColorStateList.valueOf(TEXT));
        button.setContentDescription(description);
        button.setMinimumWidth(dp(activity, 48));
        button.setMinimumHeight(dp(activity, 48));
        button.setBackgroundResource(ripple(activity));
        button.setOnClickListener(action);
        return button;
    }

    /** The mark of a tap, without a shape of its own. */
    static int ripple(Activity activity) {
        TypedValue ripple = new TypedValue();
        activity.getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true);
        return ripple.resourceId;
    }

    static Button textButton(Activity activity, String text, int color) {
        Button button = new Button(activity, null, android.R.attr.borderlessButtonStyle);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextColor(TEXT);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setBackground(round(activity, color, 20));
        button.setPadding(dp(activity, 18), 0, dp(activity, 18), 0);
        return button;
    }

    static TextView words(Activity activity, String text, int size, int color, boolean bold) {
        TextView view = new TextView(activity);
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setPadding(0, dp(activity, 6), 0, dp(activity, 6));
        return view;
    }

    static GradientDrawable round(Context context, int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(context, radius));
        return shape;
    }

    static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
}
