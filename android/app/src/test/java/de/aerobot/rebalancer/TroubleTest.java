package de.aerobot.rebalancer;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

import java.io.EOFException;
import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;

import javax.net.ssl.SSLHandshakeException;

public class TroubleTest {
    @Test
    public void aLineWithoutAnAnswerIsSaidInWords() {
        assertEquals("Adresse nicht gefunden (kein Internet?)", Trouble.describe(new UnknownHostException("Unable to resolve host \"a.example\"")));
        assertEquals("Zeitüberschreitung", Trouble.describe(new SocketTimeoutException("timeout")));
        assertEquals("Verbindung abgelehnt", Trouble.describe(new ConnectException("Failed to connect to a.example/1.2.3.4:443")));
        assertEquals("Verschlüsselte Verbindung fehlgeschlagen", Trouble.describe(new SSLHandshakeException("connection closed")));
        for (IOException e : new IOException[] {
            new SocketException("Connection reset"),
            new SocketException("Software caused connection abort"),
            new EOFException(),
            new IOException("unexpected end of stream on com.android.okhttp.Address@1234"),
            new IOException("Unexpected response code for CONNECT: 403"),
        }) {
            assertEquals("Verbindung abgebrochen", Trouble.describe(e));
        }
    }

    @Test
    public void theAppsOwnTextsAndAFullPhoneStayWhatTheyAre() {
        assertEquals("Adresse nicht erlaubt: a.example", Trouble.describe(new Trouble.Own("Adresse nicht erlaubt: a.example")));
        assertEquals("Kein Platz auf dem Handy", Trouble.describe(new IOException("write failed: ENOSPC (No space left on device)")));
        assertEquals("IllegalStateException: x", Trouble.describe(new IllegalStateException("x")));
    }
}
