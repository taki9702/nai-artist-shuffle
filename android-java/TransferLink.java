package __PKG__;

import java.io.Closeable;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

// 폰끼리 직접 전송의 연결 부분 (안드로이드와 상관없는 순수 자바).
// 한 묶음 = 길이(4바이트) + IV(12바이트) + AES-GCM 암호문. 열쇠는 보내는 폰 화면의 숫자에서 만들어서, 숫자를 모르는 기기는 읽지도 끼어들지도 못한다.
// 보내는 폰이 서버가 되고, 받는 폰이 물어보면(ask) 대답한다.
class TransferLink implements Closeable {
    static final int PORT = 47815;
    static final int MAX = 48 * 1024 * 1024;
    static final byte ASK = 1;
    static final byte ANSWER = 2;
    private static final byte[] HELLO = "NAI-TRANSFER-1".getBytes(StandardCharsets.UTF_8);
    private static final SecureRandom RND = new SecureRandom();

    interface Handler { byte[] answer(byte[] ask) throws Exception; }

    private final Socket socket;
    private final SecretKeySpec key;
    private final DataInputStream in;
    private final DataOutputStream out;

    TransferLink(Socket socket, byte[] key) throws IOException {
        this.socket = socket;
        this.key = new SecretKeySpec(key, "AES");
        socket.setTcpNoDelay(true);
        in = new DataInputStream(new java.io.BufferedInputStream(socket.getInputStream(), 65536));
        out = new DataOutputStream(new java.io.BufferedOutputStream(socket.getOutputStream(), 65536));
    }

    // 묻는 쪽과 대답하는 쪽의 묶음을 구별해 되돌려 보내기를 막는다 (dir)
    private void write(byte dir, byte[] plain) throws IOException {
        try {
            byte[] iv = new byte[12];
            RND.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
            c.updateAAD(new byte[] { dir });
            byte[] body = c.doFinal(plain);
            out.writeInt(iv.length + body.length);
            out.write(iv);
            out.write(body);
            out.flush();
        } catch (java.security.GeneralSecurityException e) {
            throw new IOException("암호화 오류: " + e.getMessage());
        }
    }

    private byte[] read(byte dir) throws IOException {
        int n = in.readInt();
        if (n < 28 || n > MAX) throw new IOException("알 수 없는 연결");
        byte[] all = new byte[n];
        in.readFully(all);
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, all, 0, 12));
            c.updateAAD(new byte[] { dir });
            return c.doFinal(all, 12, n - 12);
        } catch (java.security.GeneralSecurityException e) {
            throw new IOException("번호가 맞지 않는 연결");
        }
    }

    // ---------------------------------------------------------------- 받는 폰
    static TransferLink connect(Socket s, String host, int port, byte[] key, int timeout) throws IOException {
        try {
            s.connect(new InetSocketAddress(host, port), timeout);
            s.setSoTimeout(timeout);
            TransferLink l = new TransferLink(s, key);
            l.write(ASK, HELLO);
            if (!Arrays.equals(l.read(ANSWER), HELLO)) throw new IOException("알 수 없는 연결");
            s.setSoTimeout(90000);
            return l;
        } catch (IOException | RuntimeException e) {
            try { s.close(); } catch (IOException ignored) { }
            throw e;
        }
    }

    // 같은 핫스팟 안의 주소를 한꺼번에 두드려 번호가 맞는 폰을 찾는다. 앞에 있는 길부터 시도하고, 하나 찾으면 나머지는 그만둔다.
    interface Way { Socket open() throws Exception; }
    static class Door {
        final String host;
        final Way way;
        Door(String host, Way way) { this.host = host; this.way = way; }
    }
    static TransferLink find(java.util.List<Door> doors, byte[] key) {
        final java.util.concurrent.atomic.AtomicReference<TransferLink> won = new java.util.concurrent.atomic.AtomicReference<>();
        final java.util.concurrent.CountDownLatch left = new java.util.concurrent.CountDownLatch(doors.size());
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(Math.max(1, Math.min(96, doors.size())));
        for (Door d : doors) pool.execute(() -> {
            try {
                if (won.get() != null) return;
                Socket s = d.way.open();
                TransferLink l = connect(s, d.host, PORT, key, 2500);
                if (won.compareAndSet(null, l)) while (left.getCount() > 0) left.countDown();
                else l.close();
            } catch (Exception ignored) {
                // 그 주소에는 없다
            } finally {
                left.countDown();
            }
        });
        try { left.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        pool.shutdown();
        return won.get();
    }

    synchronized byte[] ask(byte[] q) throws IOException {
        write(ASK, q);
        return read(ANSWER);
    }

    @Override
    public void close() { try { socket.close(); } catch (IOException ignored) { } }

    // ---------------------------------------------------------------- 보내는 폰
    static class Server implements Closeable {
        private final ServerSocket server;
        private final byte[] key;
        private final Handler handler;
        private final Set<Socket> open = ConcurrentHashMap.newKeySet();
        private final java.util.concurrent.atomic.AtomicInteger live = new java.util.concurrent.atomic.AtomicInteger();
        private final Runnable idle;   // 이어져 있던 폰이 모두 끊겼을 때
        private volatile boolean closed = false;

        Server(byte[] key, Handler handler, Runnable idle) throws IOException {
            this.key = key;
            this.handler = handler;
            this.idle = idle;
            server = listen();
            Thread t = new Thread(this::accept, "nai-transfer");
            t.setDaemon(true);
            t.start();
        }

        // 방금 닫은 자리는 잠깐 뒤에야 비므로 몇 번 다시 해 본다
        private static ServerSocket listen() throws IOException {
            for (int i = 0; ; i++) {
                ServerSocket s = new ServerSocket();
                try {
                    s.setReuseAddress(true);
                    s.bind(new InetSocketAddress(PORT));
                    return s;
                } catch (IOException e) {
                    s.close();
                    if (i >= 15) throw e;
                    try { Thread.sleep(200); } catch (InterruptedException x) { throw e; }
                }
            }
        }

        private void accept() {
            while (!closed) {
                Socket s;
                try { s = server.accept(); } catch (IOException e) { if (closed) return; continue; }
                if (open.size() >= 32) { try { s.close(); } catch (IOException ignored) { } continue; }
                open.add(s);
                if (closed) { try { s.close(); } catch (IOException ignored) { } return; }
                Thread t = new Thread(() -> serve(s), "nai-transfer-link");
                t.setDaemon(true);
                t.start();
            }
        }

        private void serve(Socket s) {
            boolean joined = false;
            try {
                s.setSoTimeout(10000);
                TransferLink l = new TransferLink(s, key);
                if (!Arrays.equals(l.read(ASK), HELLO)) return;
                live.incrementAndGet();
                joined = true;
                l.write(ANSWER, HELLO);
                s.setSoTimeout(10 * 60 * 1000);
                while (!closed) l.write(ANSWER, handler.answer(l.read(ASK)));
            } catch (Exception ignored) {
                // 끊기면 받는 폰이 번호를 다시 넣어 이어 받는다
            } finally {
                open.remove(s);
                try { s.close(); } catch (IOException ignored) { }
                if (joined && live.decrementAndGet() == 0 && !closed) idle.run();
            }
        }

        @Override
        public void close() {
            closed = true;
            try { server.close(); } catch (IOException ignored) { }
            for (Socket s : open) try { s.close(); } catch (IOException ignored) { }
        }
    }
}
