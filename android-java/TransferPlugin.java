package __PKG__;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

// 폰끼리 직접 전송: 핫스팟(또는 같은 와이파이) 안에서만 오가고 인터넷을 거치지 않는다. 무엇을 보낼지는 웹(transfer.js)이 정한다.
@CapacitorPlugin(name = "Transfer")
public class TransferPlugin extends Plugin {
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<String, SynchronousQueue<byte[]>> waiting = new ConcurrentHashMap<>();
    private final AtomicLong seq = new AtomicLong();
    private volatile TransferLink.Server server;
    private volatile TransferLink link;

    private static byte[] unhex(String s) {
        byte[] b = new byte[s.length() / 2];
        for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
        return b;
    }

    // 와이파이·핫스팟의 주소만 (통신사 데이터망·VPN 제외)
    private static List<InterfaceAddress> local() {
        List<InterfaceAddress> out = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.isPointToPoint()) continue;
                String name = String.valueOf(n.getName());
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("pdp") || name.startsWith("dummy") || name.startsWith("tun") || name.startsWith("clat") || name.startsWith("v4-")) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getAddress() instanceof Inet4Address && a.getAddress().isSiteLocalAddress()) out.add(a);
            }
        } catch (Exception ignored) { }
        return out;
    }

    private static boolean sameNet(InterfaceAddress a, InetAddress to) {
        byte[] x = a.getAddress().getAddress(), y = to.getAddress();
        if (x.length != y.length) return false;
        for (int i = 0; i < a.getNetworkPrefixLength(); i++) if (((x[i / 8] ^ y[i / 8]) & (0x80 >> (i % 8))) != 0) return false;
        return true;
    }

    private void closeAll() {
        TransferLink.Server s = server;
        TransferLink l = link;
        server = null;
        link = null;
        if (s != null) s.close();
        if (l != null) l.close();
    }

    @Override
    protected void handleOnDestroy() { closeAll(); pool.shutdownNow(); }

    // ---------------------------------------------------------------- 보내는 폰
    @PluginMethod
    public void serve(PluginCall call) {
        final String key = call.getString("key", "");
        pool.execute(() -> {
            try {
                closeAll();
                TransferLink.Server s = new TransferLink.Server(unhex(key), this::fromWeb, () -> notifyListeners("drop", new JSObject()));
                server = s;
                JSObject r = new JSObject();
                r.put("port", s.port());
                call.resolve(r);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    // 지금 이 폰의 와이파이·핫스팟 주소 (핫스팟을 나중에 켜도 QR이 따라가게 자주 물어본다)
    @PluginMethod
    public void addresses(PluginCall call) {
        JSArray list = new JSArray();
        for (InterfaceAddress a : local()) list.put(a.getAddress().getHostAddress());
        JSObject r = new JSObject();
        r.put("list", list);
        call.resolve(r);
    }

    // 받는 폰의 물음을 웹에 넘기고 대답을 기다린다
    private byte[] fromWeb(byte[] ask) throws Exception {
        String id = String.valueOf(seq.incrementAndGet());
        SynchronousQueue<byte[]> q = new SynchronousQueue<>();
        waiting.put(id, q);
        try {
            JSObject o = new JSObject();
            o.put("id", id);
            o.put("ask", new String(ask, "UTF-8"));
            notifyListeners("ask", o);
            byte[] a = q.poll(80, TimeUnit.SECONDS);
            if (a == null) throw new IOException("대답이 없어요");
            return a;
        } finally {
            waiting.remove(id);
        }
    }

    @PluginMethod
    public void reply(PluginCall call) {
        final String id = call.getString("id", "");
        final String data = call.getString("data", "");
        pool.execute(() -> {
            try {
                SynchronousQueue<byte[]> q = waiting.get(id);
                if (q != null) q.offer(Base64.decode(data, Base64.DEFAULT), 5, TimeUnit.SECONDS);
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    // ---------------------------------------------------------------- 받는 폰
    // 인터넷이 안 되는 핫스팟에 붙으면 안드로이드가 앱의 연결을 모바일 데이터로 보낼 수 있어서, 와이파이로 못 박은 길까지 한꺼번에 시도한다.
    @PluginMethod
    public void connect(PluginCall call) {
        final JSArray addrs = call.getArray("addrs", new JSArray());
        final int port = call.getInt("port", 0);
        final String keyHex = call.getString("key", "");
        pool.execute(() -> {
            try {
                closeAll();
                final byte[] key = unhex(keyHex);
                CompletionService<TransferLink> cs = new ExecutorCompletionService<>(pool);
                List<Future<TransferLink>> all = new ArrayList<>();
                ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
                for (int i = 0; i < addrs.length(); i++) {
                    final String host = addrs.getString(i);
                    final InetAddress to = InetAddress.getByName(host);
                    List<Callable<Socket>> ways = new ArrayList<>();
                    for (Network n : cm.getAllNetworks()) {
                        NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                        if (nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) ways.add(() -> { Socket s = new Socket(); n.bindSocket(s); return s; });
                    }
                    for (InterfaceAddress a : local()) if (sameNet(a, to)) ways.add(() -> { Socket s = new Socket(); s.bind(new InetSocketAddress(a.getAddress(), 0)); return s; });
                    ways.add(Socket::new);
                    for (Callable<Socket> w : ways) all.add(cs.submit(() -> TransferLink.connect(w.call(), host, port, key, 6000)));
                }
                TransferLink won = null;
                for (int i = 0; i < all.size(); i++) {
                    TransferLink l;
                    try { l = cs.take().get(); } catch (java.util.concurrent.ExecutionException e) { continue; }
                    if (won == null) { won = l; link = l; call.resolve(); } else l.close();
                }
                if (won == null) call.reject("연결하지 못했어요");
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void ask(PluginCall call) {
        final String q = call.getString("ask", "");
        final TransferLink l = link;
        pool.execute(() -> {
            try {
                if (l == null) throw new IOException("연결이 끊겼어요");
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(l.ask(q.getBytes("UTF-8")), Base64.NO_WRAP));
                call.resolve(r);
            } catch (Exception e) {
                l_close(l);
                call.reject("연결이 끊겼어요");
            }
        });
    }

    private static void l_close(TransferLink l) { if (l != null) l.close(); }

    @PluginMethod
    public void close(PluginCall call) {
        pool.execute(() -> { closeAll(); call.resolve(); });
    }
}
