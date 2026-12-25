package de.aerobot.rebalancer;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Log;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The private key of the bot wallet, encrypted with an AES key that never leaves the Android Keystore. The key is
 * usable without unlocking the phone, so the bot can sign in the background.
 */
final class KeyVault {
    private final String alias;
    private static final byte VERSION = 1;
    private final AtomicFile file;

    /** The vault with the keys of the wallet. */
    KeyVault(Context context) {
        this(context, "aerobot-wallet", "tresor.bin");
    }

    /** Another secret, in a file of its own under a key of its own (the wallet's is not touched). */
    KeyVault(Context context, String alias, String name) {
        this.alias = alias;
        file = new AtomicFile(new File(context.getNoBackupFilesDir(), name));
    }

    synchronized String load() {
        byte[] data;
        try {
            data = file.readFully();
        } catch (FileNotFoundException e) {
            return null;
        } catch (IOException e) {
            throw new IllegalStateException("Tresor nicht lesbar");
        }
        try {
            ByteBuffer buffer = ByteBuffer.wrap(data);
            if (buffer.get() != VERSION) throw new GeneralSecurityException("unbekanntes Format");
            byte[] iv = new byte[buffer.get()];
            buffer.get(iv);
            byte[] sealed = new byte[buffer.remaining()];
            buffer.get(sealed);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(sealed), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IOException | RuntimeException e) {
            Log.e(EngineHost.TAG, "Tresor: entschlüsseln fehlgeschlagen", e);
            throw new IllegalStateException("Schlüssel nicht entschlüsselbar");
        }
    }

    synchronized boolean save(String secret) {
        byte[] data;
        try {
            data = seal(secret);
        } catch (GeneralSecurityException | IOException | RuntimeException first) {
            data = sealAgain(secret, first);
            if (data == null) return false;
        }
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(data);
            file.finishWrite(out);
            return true;
        } catch (IOException | RuntimeException e) {
            Log.e(EngineHost.TAG, "Tresor: speichern fehlgeschlagen", e);
            if (out != null) file.failWrite(out);
            return false;
        }
    }

    /**
     * The Keystore did not encrypt. Its key only makes way for a new one when it cannot read the vault either: what is
     * in the file is lost without it, and the Keystore may just have been busy. Null: not possible, everything stays.
     */
    private byte[] sealAgain(String secret, Exception first) {
        try {
            return seal(secret);
        } catch (GeneralSecurityException | IOException | RuntimeException second) {
            Log.w(EngineHost.TAG, "Tresor: verschlüsseln fehlgeschlagen", first);
        }
        try {
            if (load() != null) return null;
        } catch (IllegalStateException e) {
            // (not readable any more: a system update or a broken Keystore entry took the key)
            Log.w(EngineHost.TAG, "Tresor: Schlüssel unbrauchbar, erzeuge einen neuen");
        }
        deleteKey();
        try {
            return seal(secret);
        } catch (GeneralSecurityException | IOException | RuntimeException e) {
            Log.e(EngineHost.TAG, "Tresor: verschlüsseln fehlgeschlagen", e);
            return null;
        }
    }

    private byte[] seal(String secret) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] iv = cipher.getIV();
        byte[] sealed = cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8));
        ByteBuffer buffer = ByteBuffer.allocate(2 + iv.length + sealed.length);
        buffer.put(VERSION).put((byte) iv.length).put(iv).put(sealed);
        return buffer.array();
    }

    synchronized void clear() {
        file.delete();
        deleteKey();
    }

    private void deleteKey() {
        try {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            store.deleteEntry(alias);
        } catch (GeneralSecurityException | IOException e) {
            Log.w(EngineHost.TAG, "Tresor: Keystore-Eintrag nicht gelöscht", e);
        }
    }

    private SecretKey key(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key key = store.getKey(alias, null);
        if (key instanceof SecretKey) return (SecretKey) key;
        if (!create) throw new GeneralSecurityException("kein Schlüssel im Keystore");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }
}
