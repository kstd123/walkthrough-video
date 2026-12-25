package dev.walkthrough.lumo;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

// An offline Android fixture. No accounts, storage, permissions or network calls.
public final class LumoActivity extends Activity {
    private final int ink = Color.rgb(27, 35, 59);
    private final int slate = Color.rgb(89, 102, 128);
    private final int iris = Color.rgb(81, 67, 208);
    private final int pale = Color.rgb(235, 233, 255);
    private boolean unreadOnly;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout box(int direction) {
        LinearLayout view = new LinearLayout(this);
        view.setOrientation(direction);
        view.setGravity(Gravity.CENTER_VERTICAL);
        return view;
    }

    private GradientDrawable pill(int color, int radius) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(radius));
        return background;
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView label = new TextView(this);
        label.setText(value);
        label.setTextColor(color);
        label.setTextSize(size);
        if (bold) label.setTypeface(Typeface.DEFAULT_BOLD);
        return label;
    }

    private void gap(LinearLayout parent, int height) {
        parent.addView(new View(this), 1, dp(height));
    }

    private void addRow(LinearLayout list, String title, String note, boolean unread) {
        if (unreadOnly && !unread) return;
        LinearLayout row = box(LinearLayout.HORIZONTAL);
        row.setBackground(pill(Color.WHITE, 16));
        row.setPadding(dp(16), dp(16), dp(16), dp(16));
        TextView monogram = text(title.substring(0, 1), 19, unread ? iris : slate, true);
        monogram.setGravity(Gravity.CENTER);
        monogram.setBackground(pill(unread ? pale : Color.rgb(240, 242, 246), 12));
        row.addView(monogram, dp(44), dp(44));
        LinearLayout copy = box(LinearLayout.VERTICAL);
        copy.setPadding(dp(12), 0, dp(8), 0);
        copy.addView(text(title, 16, ink, true));
        copy.addView(text(note, 13, slate, false));
        row.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        View dot = new View(this);
        dot.setBackground(pill(unread ? iris : Color.TRANSPARENT, 4));
        row.addView(dot, dp(8), dp(8));
        list.addView(row, -1, -2);
        gap(list, 10);
    }

    private void populate(LinearLayout list) {
        list.removeAllViews();
        addRow(list, "Launch brief", "A new checklist from Maya", true);
        addRow(list, "Roadmap", "July milestones", false);
        addRow(list, "Design review", "Two comments on the cover", true);
        addRow(list, "Team notes", "Highlights from Monday", false);
        addRow(list, "Mobile preview", "A build is ready to review", true);
        addRow(list, "Weekly recap", "Your team in numbers", false);
    }

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        LinearLayout root = box(LinearLayout.VERTICAL);
        root.setGravity(Gravity.TOP);
        root.setPadding(dp(22), dp(64), dp(22), dp(28));
        root.setBackgroundColor(Color.rgb(245, 246, 251));
        root.addView(text("Lumo", 20, iris, true));
        gap(root, 26);
        LinearLayout heading = box(LinearLayout.HORIZONTAL);
        heading.addView(text("Inbox", 36, ink, true), new LinearLayout.LayoutParams(0, -2, 1));
        root.addView(heading, -1, -2);
        TextView summary = text("All messages", 16, slate, false);
        root.addView(summary);
        gap(root, 22);
        LinearLayout list = box(LinearLayout.VERTICAL);
        root.addView(list, -1, -2);
        populate(list);

        Button filter = new Button(this);
        filter.setText("Filter");
        filter.setAllCaps(false);
        filter.setTextColor(Color.WHITE);
        filter.setBackground(pill(iris, 22));
        filter.setOnClickListener(v -> {
            unreadOnly = !unreadOnly;
            if (unreadOnly) summary.setText("Unread only");
            else summary.setText("All messages");
            populate(list);
            list.setTranslationY(dp(12));
            list.setAlpha(0.45f);
            list.animate().translationY(0).alpha(1).setDuration(330).start();
        });
        heading.addView(filter, dp(92), dp(44));
        setContentView(root);
    }
}
