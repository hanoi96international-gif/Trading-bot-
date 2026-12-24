P=/product/app/webview/webview.apk; D=/data/local/ca-alle
i=0; until [ -s /data/local/wv.apk ] && [ -f $P ] && [ -d /apex/com.android.conscrypt/cacerts ]; do sleep 0.5; i=$((i+1)); [ $i -gt 200 ] && exit 1; done
mount --bind /data/local/wv.apk $P; mount --bind $D /apex/com.android.conscrypt/cacerts
echo "frueh: $(dd if=$P bs=1 skip=170518839 count=2 2>/dev/null | xxd -p) CA $(ls /apex/com.android.conscrypt/cacerts | grep -c '5911c3a8\|0266b358') zygote [$(pidof zygote64)] vorlader [$(pidof webview_zygote)]"
