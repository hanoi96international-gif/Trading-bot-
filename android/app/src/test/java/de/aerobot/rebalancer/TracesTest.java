package de.aerobot.rebalancer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class TracesTest {
    @Rule public final TemporaryFolder folder = new TemporaryFolder();

    private File file(String path) throws IOException {
        File file = new File(folder.getRoot(), path);
        assertTrue(file.getParentFile().isDirectory() || file.getParentFile().mkdirs());
        Files.write(file.toPath(), "https://seite.example/".getBytes());
        return file;
    }

    private File cache() {
        return new File(folder.getRoot(), "cache");
    }

    private File webview() {
        return new File(folder.getRoot(), "webview");
    }

    @Test
    public void theNamesOfThePagesGoInEveryProfile() throws IOException {
        File log = file("webview/Default/Session Storage/000003.log");
        File nested = file("webview/Profile 1/Session Storage/alt/000001.ldb");
        File cookies = file("webview/Default/Cookies");
        File top = file("webview/pref_store");
        File cached = file("cache/WebView/Default/HTTP Cache/abc_0");
        Traces.sweep(webview(), cache(), false);
        assertFalse(log.getParentFile().exists());
        assertFalse(nested.getParentFile().getParentFile().exists());
        // closed properly: the rest was deleted then, what is there is none of a page
        assertTrue(cookies.exists());
        assertTrue(top.exists());
        assertTrue(cached.exists());
    }

    @Test
    public void allOfABrowserKilledWithAPageOpenGoes() throws Exception {
        File cookies = file("webview/Profile 1/Cookies");
        File stored = file("webview/Default/Local Storage/leveldb/000003.log");
        File settings = file("webview/Default/Preferences");
        file("cache/WebView/Default/HTTP Cache/abc_0");
        File other = file("cache/anderes.txt");
        // one that a start before could not finish
        file("cache/weg-1/rest");
        Traces.sweep(webview(), cache(), true);
        assertFalse(cookies.exists());
        assertFalse(stored.exists());
        assertTrue(settings.exists());
        assertFalse(new File(cache(), "WebView").exists());
        for (int i = 0; i < 100 && cache().list().length > 1; i++) Thread.sleep(20);
        assertEquals(1, cache().list().length);
        assertTrue(other.exists());
    }

    @Test
    public void nothingThereYet() throws IOException {
        Traces.sweep(webview(), cache(), true);
        assertEquals(0, folder.getRoot().list().length);
    }
}
