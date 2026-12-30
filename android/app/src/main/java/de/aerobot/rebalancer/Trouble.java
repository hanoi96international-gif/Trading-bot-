package de.aerobot.rebalancer;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;

import javax.net.ssl.SSLException;

/** What went wrong with a request or a download, in words for the user (Java's own texts are English). */
final class Trouble {
    private Trouble() {
    }

    /** A text of the app itself: shown as it is. The page tells these from a line without an answer (device.ts). */
    static final class Own extends IOException {
        private static final long serialVersionUID = 1L;

        Own(String text) {
            super(text);
        }
    }

    static String describe(Exception e) {
        if (e instanceof Own) return e.getMessage();
        if (e instanceof UnknownHostException) return "Adresse nicht gefunden (kein Internet?)";
        if (e instanceof SocketTimeoutException) return "Zeitüberschreitung";
        if (e instanceof ConnectException) return "Verbindung abgelehnt";
        if (e instanceof SSLException) return "Verschlüsselte Verbindung fehlgeschlagen";
        String message = e.getMessage();
        if (message != null && message.contains("ENOSPC")) return "Kein Platz auf dem Handy";
        // ("Connection reset", "Software caused connection abort", "unexpected end of stream on com.android.okhttp.Address@…")
        if (e instanceof IOException) return "Verbindung abgebrochen";
        return e.getClass().getSimpleName() + (message == null ? "" : ": " + message);
    }
}
