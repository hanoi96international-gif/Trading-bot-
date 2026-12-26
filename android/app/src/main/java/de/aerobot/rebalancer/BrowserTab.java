package de.aerobot.rebalancer;

import android.graphics.Bitmap;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;

import androidx.webkit.ScriptHandler;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** One page of the wallet browser and what belongs to it alone ({@link BrowserPane}). Main thread, except where noted. */
final class BrowserTab {
    final int id;
    /** The tab whose link opened this one: back from its first page leads there. */
    BrowserTab opener;
    /** Null while the tab sleeps: then only its address and its history are kept. */
    WebView web;
    /** The history of a sleeping tab. */
    Bundle memory;
    /** What stands in the place of a page that is not shown (fraud, no answer, not compared yet). */
    View blocked;
    /** The page on the screen (read by the threads that load its parts). */
    volatile String host = "";
    /** The page that was asked for last (also one that is not on the screen yet). */
    volatile String wanted = "";
    String url = "";
    String title = "";
    Bitmap picture;
    int progress = 100;
    /** The address in the bar was typed or chosen, but its page is not on the screen yet. */
    boolean pending;
    /** The page waits for the list of fraud pages. */
    boolean held;
    /** The page did not answer: that is no block, nothing is wrong with it. */
    boolean silent;
    /** The last http address that was opened with https instead, and when. */
    String upgraded = "";
    long upgradedAt;
    /** The page as a computer sees it, and the script that keeps it as wide as on one. */
    boolean desktop;
    ScriptHandler wide;
    /** When it was on the screen last, and when its WebView was made. */
    long seen;
    long made;
    /** What the guard in its pages listens to (new for every time the browser opens). */
    String guardWord = "";
    final AtomicInteger stopped = new AtomicInteger();
    /** Questions of the page to the user that came while it was not on the screen: asked when it is again. */
    final List<Runnable> waiting = new ArrayList<>();

    BrowserTab(int id) {
        this.id = id;
    }

    /** Its name for people: the title of the page, else the site. */
    String name() {
        return title.isEmpty() ? site() : title;
    }

    String site() {
        return host.startsWith("www.") ? host.substring(4) : host;
    }
}
