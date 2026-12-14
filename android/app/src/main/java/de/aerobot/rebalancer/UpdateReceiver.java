package de.aerobot.rebalancer;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Answers of the Android installer to an update of the app (see Updater). */
public final class UpdateReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (Updater.ACTION_STATUS.equals(intent.getAction())) Updater.onInstallStatus(context, intent);
    }
}
