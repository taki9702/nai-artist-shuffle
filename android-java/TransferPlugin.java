package __PKG__;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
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
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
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
    private static List<InetAddress> local() {
        List<InetAddress> out = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.isPointToPoint()) continue;
                String name = String.valueOf(n.getName());
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("pdp") || name.startsWith("dummy") || name.startsWith("tun") || name.startsWith("clat") || name.startsWith("v4-")) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getAddress() instanceof Inet4Address && a.getAddress().isSiteLocalAddress()) out.add(a.getAddress());
            }
        } catch (Exception ignored) { }
        return out;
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
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    // 지금 이 폰의 와이파이·핫스팟 주소 (핫스팟을 나중에 켜도 화면이 따라가게 자주 물어본다)
    @PluginMethod
    public void addresses(PluginCall call) {
        JSArray list = new JSArray();
        for (InetAddress a : local()) list.put(a.getHostAddress());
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
    // 이 폰이 붙어 있는 핫스팟·와이파이 안에서 보내는 폰을 찾는다 (핫스팟을 켠 폰의 주소부터).
    // 인터넷이 안 되는 핫스팟에 붙으면 안드로이드가 앱의 연결을 모바일 데이터로 보낼 수 있어서, 와이파이로 못 박은 길로도 시도한다.
    @PluginMethod
    public void connect(PluginCall call) {
        final String keyHex = call.getString("key", "");
        pool.execute(() -> {
            try {
                closeAll();
                List<TransferLink.Door> first = new ArrayList<>();
                List<TransferLink.Door> rest = new ArrayList<>();
                ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
                for (InetAddress me : local()) {
                    Network wifi = null;
                    List<String> gates = new ArrayList<>();
                    for (Network n : cm.getAllNetworks()) {
                        NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                        LinkProperties lp = cm.getLinkProperties(n);
                        if (nc == null || lp == null || !nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) continue;
                        for (LinkAddress a : lp.getLinkAddresses()) if (me.equals(a.getAddress())) wifi = n;
                        if (n.equals(wifi)) for (RouteInfo r : lp.getRoutes()) if (r.getGateway() instanceof Inet4Address && !r.getGateway().isAnyLocalAddress()) gates.add(r.getGateway().getHostAddress());
                    }
                    final Network net = wifi;
                    String mine = me.getHostAddress();
                    String head = mine.substring(0, mine.lastIndexOf('.') + 1);
                    for (int i = 1; i < 255; i++) {
                        String host = head + i;
                        if (host.equals(mine)) continue;
                        List<TransferLink.Door> to = gates.contains(host) ? first : rest;
                        if (net != null) to.add(new TransferLink.Door(host, () -> { Socket s = new Socket(); net.bindSocket(s); return s; }));
                        else to.add(new TransferLink.Door(host, () -> { Socket s = new Socket(); s.bind(new InetSocketAddress(me, 0)); return s; }));
                    }
                }
                first.addAll(rest);
                if (first.isEmpty()) { call.reject("no-wifi"); return; }
                TransferLink l = TransferLink.find(first, unhex(keyHex));
                if (l == null) { call.reject("not-found"); return; }
                link = l;
                call.resolve();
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
