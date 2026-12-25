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

    @Test
    public void theNamesOfThePagesGoInEveryProfile() throws IOException {
        File log = file("Default/Session Storage/000003.log");
        File nested = file("Profile 1/Session Storage/alt/000001.ldb");
        // the app's own data stay
        File app = file("Default/Local Storage/leveldb/000003.log");
        File top = file("pref_store");
        Traces.sweep(folder.getRoot());
        assertFalse(log.getParentFile().exists());
        assertFalse(nested.getParentFile().getParentFile().exists());
        assertTrue(app.exists());
        assertTrue(top.exists());
    }

    @Test
    public void nothingThereYet() throws IOException {
        Traces.sweep(new File(folder.getRoot(), "fehlt"));
        Traces.sweep(folder.newFolder("leer"));
        assertEquals(1, folder.getRoot().list().length);
    }
}
