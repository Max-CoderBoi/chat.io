"use client";

import { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
import {
  generateRSAKeyPair,
  importRSAPublicKey,
  generateAESKey,
  exportAESKey,
  importAESKey,
  rsaEncrypt,
  rsaDecrypt,
  aesEncryptMessage,
  aesDecryptMessage,
  hashPassword,
} from "../utils/crypto";

export default function ChatApp() {
  const [socket, setSocket] = useState(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [users, setUsers] = useState([]);
  const [activeChat, setActiveChat] = useState(null);
  const [messages, setMessages] = useState({});
  const [inputMessage, setInputMessage] = useState("");
  const [mitmLogs, setMitmLogs] = useState([]);
  const [keys, setKeys] = useState({});
  const [sharedAesKeys, setSharedAesKeys] = useState({});
  const sharedAesKeysRef = useRef(sharedAesKeys);
  const messagesEndRef = useRef(null);
  const mitmEndRef = useRef(null);

  useEffect(() => {
    sharedAesKeysRef.current = sharedAesKeys;
  }, [sharedAesKeys]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activeChat]);

  useEffect(() => {
    mitmEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mitmLogs]);

  const handleLogin = async (e) => {
    e.preventDefault();
    const rsaKeys = await generateRSAKeyPair();
    setKeys(rsaKeys);
    const passwordHash = await hashPassword(password);
    const newSocket = io("http://localhost:3001");

    newSocket.on("connect", () => {
      newSocket.emit(
        "register",
        { username, passwordHash, publicKey: rsaKeys.publicKeyBase64 },
        (res) => {
          if (res.success) {
            setSocket(newSocket);
            setIsLoggedIn(true);
          }
        }
      );
    });

    newSocket.on("user_list", (list) => {
      setUsers(list.filter((u) => u !== username));
    });

    newSocket.on("receive_aes_key", async ({ from, encryptedAesKey }) => {
      const aesKeyBase64 = await rsaDecrypt(rsaKeys.privateKey, encryptedAesKey);
      const aesKey = await importAESKey(aesKeyBase64);
      setSharedAesKeys((prev) => ({ ...prev, [from]: aesKey }));
    });

    newSocket.on("receive_message", async ({ from, iv, encryptedMessage }) => {
      const aesKey = sharedAesKeysRef.current[from];
      if (!aesKey) return;
      const decrypted = await aesDecryptMessage(aesKey, iv, encryptedMessage);
      setMessages((prev) => ({
        ...prev,
        [from]: [...(prev[from] || []), { from, text: decrypted }],
      }));
    });

    newSocket.on("mitm_intercept", (log) => {
      setMitmLogs((prev) => [
        ...prev,
        { ...log, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) },
      ]);
    });
  };

  const startChat = (target) => {
    setActiveChat(target);
    if (!sharedAesKeys[target]) {
      socket.emit("request_public_key", target, async (res) => {
        const aesKey = await generateAESKey();
        const aesKeyBase64 = await exportAESKey(aesKey);
        const encryptedAesKey = await rsaEncrypt(
          await importRSAPublicKey(res.publicKey),
          aesKeyBase64
        );
        socket.emit("send_aes_key", { to: target, encryptedAesKey });
        setSharedAesKeys((prev) => ({ ...prev, [target]: aesKey }));
      });
    }
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!inputMessage.trim() || !activeChat || !sharedAesKeys[activeChat]) return;
    const text = inputMessage;
    setInputMessage("");
    setMessages((prev) => ({
      ...prev,
      [activeChat]: [...(prev[activeChat] || []), { from: username, text }],
    }));
    const { iv, ciphertext } = await aesEncryptMessage(sharedAesKeys[activeChat], text);
    socket.emit("send_message", { to: activeChat, iv, encryptedMessage: ciphertext });
  };

  // ─── LOGIN ──────────────────────────────────────────────────────────────────
  if (!isLoggedIn) {
    return (
      <>
        <style>{`html,body{margin:0;padding:0;height:100%;}`}</style>
        <div style={styles.loginWrapper}>
          <div style={styles.loginCard}>
            <div style={styles.loginLogo}>💬</div>
            <h2 style={styles.loginTitle}>SecureChat</h2>
            <p style={styles.loginSub}>End-to-end encrypted · RSA + AES-256</p>
            <form onSubmit={handleLogin} style={styles.loginForm}>
              <input
                style={styles.loginInput}
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
              />
              <input
                style={styles.loginInput}
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button style={styles.loginBtn} type="submit">
                Connect &amp; Generate Keys
              </button>
            </form>
          </div>
        </div>
      </>
    );
  }

  // ─── MAIN APP ───────────────────────────────────────────────────────────────
  return (
    <>
      <style>{`
        html, body, #__next {
          margin: 0; padding: 0;
          height: 100%; width: 100%;
          overflow: hidden;
        }
      `}</style>

      <div style={styles.appWrapper}>

        {/* ── SIDEBAR ── */}
        <div style={styles.sidebar}>
          <div style={styles.sidebarHeader}>
            <div style={styles.sidebarAvatar}>{username[0]?.toUpperCase()}</div>
            <div>
              <div style={styles.sidebarName}>{username}</div>
              <div style={styles.sidebarSub}>🔑 RSA-2048 active</div>
            </div>
          </div>
          <div style={styles.chatList}>
            {users.length === 0 ? (
              <p style={styles.noUsers}>No users online</p>
            ) : (
              users.map((u) => (
                <div
                  key={u}
                  style={{ ...styles.chatItem, background: activeChat === u ? "#d9fdd3" : "transparent" }}
                  onClick={() => startChat(u)}
                >
                  <div style={styles.chatItemAvatar}>{u[0]?.toUpperCase()}</div>
                  <div style={styles.chatItemMeta}>
                    <div style={styles.chatItemName}>{u}</div>
                    <div style={styles.chatItemSub}>
                      {sharedAesKeys[u] ? "🔒 AES-256 secured" : "Tap to start chat"}
                    </div>
                  </div>
                  {sharedAesKeys[u] && <div style={styles.onlineDot} />}
                </div>
              ))
            )}
          </div>
        </div>

        {/* ── CHAT AREA ── */}
        <div style={styles.chatArea}>
          <div style={styles.chatHeader}>
            {activeChat ? (
              <>
                <div style={styles.chatHeaderAvatar}>{activeChat[0]?.toUpperCase()}</div>
                <div>
                  <div style={styles.chatHeaderName}>{activeChat}</div>
                  <div style={styles.chatHeaderSub}>
                    {sharedAesKeys[activeChat] ? "🔒 End-to-end encrypted" : "Exchanging keys..."}
                  </div>
                </div>
              </>
            ) : (
              <span style={{ color: "#fff", opacity: 0.7, fontSize: 14 }}>
                Select a user to start chatting
              </span>
            )}
          </div>

          <div style={styles.messagesArea}>
            {activeChat &&
              (messages[activeChat] || []).map((msg, i) => {
                const isMine = msg.from === username;
                return (
                  <div key={i} style={{ display: "flex", justifyContent: isMine ? "flex-end" : "flex-start", marginBottom: 4 }}>
                    <div style={isMine ? styles.bubbleSent : styles.bubbleReceived}>
                      {!isMine && <div style={styles.bubbleSender}>{msg.from}</div>}
                      {msg.text}
                      <div style={styles.bubbleTime}>
                        {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        {isMine && " ✓✓"}
                      </div>
                    </div>
                  </div>
                );
              })}
            <div ref={messagesEndRef} />
          </div>

          {activeChat && (
            <form style={styles.inputRow} onSubmit={sendMessage}>
              <input
                style={styles.messageInput}
                placeholder={sharedAesKeys[activeChat] ? "Type a message..." : "Waiting for key exchange..."}
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                disabled={!sharedAesKeys[activeChat]}
              />
              <button
                style={{ ...styles.sendBtn, opacity: (!sharedAesKeys[activeChat] || !inputMessage.trim()) ? 0.5 : 1 }}
                type="submit"
                disabled={!sharedAesKeys[activeChat] || !inputMessage.trim()}
              >
                ➤
              </button>
            </form>
          )}
        </div>

        {/* ── MITM PANEL ── */}
        <div style={styles.mitmPanel}>
          {/* Simple header — no "Professor View" label */}
          <div style={styles.mitmHeader}>
            <div style={styles.mitmTitle}>⚠️ MitM Wiretap</div>
            <div style={styles.mitmSub}>What the attacker sees on the network</div>
          </div>

          <div style={styles.mitmBody}>
            {mitmLogs.length === 0 && (
              <div style={styles.mitmEmpty}>
                Waiting for traffic...<br />Start a chat to see intercepted data.
              </div>
            )}

            {mitmLogs.map((log, i) => (
              <div key={i} style={styles.mitmCard}>
                {/* Card header */}
                <div style={styles.mitmCardHeader}>
                  <span style={styles.mitmCardType}>
                    {log.type === "KEY_EXCHANGE" ? "🔑 Key Exchange" : "✉️ Message"}
                  </span>
                  <span style={styles.mitmCardTime}>{log.time}</span>
                </div>

                {/* Route */}
                <div style={styles.mitmSection}>
                  <span style={styles.mitmLabel}>Route</span>
                  <span style={styles.mitmValue}>{log.from} → {log.to}</span>
                </div>

                {/* IV */}
                {log.iv && (
                  <div style={styles.mitmSection}>
                    <span style={styles.mitmLabel}>IV (Random Nonce)</span>
                    <code style={styles.mitmCode}>{log.iv}</code>
                  </div>
                )}

                {/* Payload */}
                <div style={styles.mitmSection}>
                  <span style={styles.mitmLabel}>
                    {log.type === "KEY_EXCHANGE" ? "Encrypted AES Key" : "Encrypted Payload"}
                  </span>
                  <code style={styles.mitmPayload}>
                    {log.payload.length > 100 ? log.payload.slice(0, 100) + "..." : log.payload}
                  </code>
                </div>

                {/* Plain-English explanation */}
                <div style={styles.mitmExplain}>
                  {log.type === "KEY_EXCHANGE"
                    ? "This AES key is locked with RSA encryption. The attacker can see it but cannot open it — only the recipient's private RSA key can unlock it."
                    : "This is the real message, scrambled with AES-256. Without the AES key, it's meaningless random data to the attacker."}
                </div>

                {/* Verdict */}
                <div style={styles.mitmVerdict}>❌ Attacker cannot decrypt this</div>
              </div>
            ))}

            <div ref={mitmEndRef} />
          </div>
        </div>

      </div>
    </>
  );
}

// ─── STYLES ──────────────────────────────────────────────────────────────────
const styles = {
  loginWrapper: {
    height: "100vh", display: "flex", alignItems: "center",
    justifyContent: "center", background: "#f0f2f5",
  },
  loginCard: {
    background: "#fff", borderRadius: 16, padding: "40px 32px", width: 340,
    boxShadow: "0 4px 24px rgba(0,0,0,0.10)", textAlign: "center",
  },
  loginLogo: { fontSize: 48, marginBottom: 8 },
  loginTitle: { fontSize: 22, fontWeight: 700, color: "#075e54", marginBottom: 4 },
  loginSub: { fontSize: 13, color: "#888", marginBottom: 24 },
  loginForm: { display: "flex", flexDirection: "column", gap: 12 },
  loginInput: {
    padding: "11px 14px", borderRadius: 8, border: "1px solid #ddd",
    fontSize: 14, outline: "none",
  },
  loginBtn: {
    padding: 12, borderRadius: 8, background: "#25D366", color: "#fff",
    border: "none", fontWeight: 600, fontSize: 14, cursor: "pointer",
  },

  appWrapper: {
    display: "flex", height: "100vh", width: "100vw",
    overflow: "hidden", background: "#f0f2f5",
  },

  // ── SIDEBAR — fixed narrow width ──
  sidebar: {
    width: 220, minWidth: 180,
    display: "flex", flexDirection: "column",
    background: "#fff", borderRight: "1px solid #e9edef",
    overflow: "hidden", flexShrink: 0,
  },
  sidebarHeader: {
    display: "flex", alignItems: "center", gap: 10,
    padding: "14px 16px", background: "#f0f2f5",
    borderBottom: "1px solid #e9edef", flexShrink: 0,
  },
  sidebarAvatar: {
    width: 40, height: 40, borderRadius: "50%", background: "#25D366",
    color: "#fff", display: "flex", alignItems: "center", justifyContent: "center",
    fontWeight: 700, fontSize: 16, flexShrink: 0,
  },
  sidebarName: { fontWeight: 600, fontSize: 14, color: "#111" },
  sidebarSub: { fontSize: 11, color: "#888" },
  chatList: { flex: 1, overflowY: "auto" },
  noUsers: { fontSize: 13, color: "#999", textAlign: "center", marginTop: 32, padding: "0 16px" },
  chatItem: {
    display: "flex", alignItems: "center", gap: 10,
    padding: "10px 16px", cursor: "pointer", borderBottom: "1px solid #f0f2f5",
  },
  chatItemAvatar: {
    width: 42, height: 42, borderRadius: "50%", background: "#128C7E",
    color: "#fff", display: "flex", alignItems: "center", justifyContent: "center",
    fontWeight: 700, fontSize: 16, flexShrink: 0,
  },
  chatItemMeta: { flex: 1, minWidth: 0 },
  chatItemName: { fontWeight: 600, fontSize: 14, color: "#111" },
  chatItemSub: { fontSize: 11, color: "#888", marginTop: 1 },
  onlineDot: { width: 8, height: 8, borderRadius: "50%", background: "#25D366", flexShrink: 0 },

  // ── CHAT — takes remaining space ──
  chatArea: {
    flex: 1, display: "flex", flexDirection: "column",
    background: "#efeae2", overflow: "hidden",
  },
  chatHeader: {
    display: "flex", alignItems: "center", gap: 12,
    padding: "10px 16px", background: "#075e54",
    minHeight: 58, flexShrink: 0,
  },
  chatHeaderAvatar: {
    width: 38, height: 38, borderRadius: "50%", background: "#25D366",
    color: "#fff", display: "flex", alignItems: "center", justifyContent: "center",
    fontWeight: 700, fontSize: 15, flexShrink: 0,
  },
  chatHeaderName: { fontWeight: 600, fontSize: 15, color: "#fff" },
  chatHeaderSub: { fontSize: 11, color: "rgba(255,255,255,0.8)", marginTop: 1 },
  messagesArea: { flex: 1, overflowY: "auto", padding: "16px 12px" },
  bubbleSent: {
    background: "#d9fdd3", borderRadius: "8px 0px 8px 8px",
    padding: "7px 10px", maxWidth: 340, fontSize: 14, color: "#111",
    boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
  },
  bubbleReceived: {
    background: "#fff", borderRadius: "0px 8px 8px 8px",
    padding: "7px 10px", maxWidth: 340, fontSize: 14, color: "#111",
    boxShadow: "0 1px 2px rgba(0,0,0,0.1)",
  },
  bubbleSender: { fontSize: 11, fontWeight: 600, color: "#128C7E", marginBottom: 2 },
  bubbleTime: { fontSize: 10, color: "#999", textAlign: "right", marginTop: 3 },
  inputRow: {
    display: "flex", alignItems: "center", gap: 8,
    padding: "8px 12px", background: "#f0f2f5",
    borderTop: "1px solid #e9edef", flexShrink: 0,
  },
  messageInput: {
    flex: 1, padding: "9px 14px", borderRadius: 24,
    border: "none", background: "#fff", fontSize: 14,
    outline: "none", color: "#111",
  },
  sendBtn: {
    width: 40, height: 40, borderRadius: "50%", background: "#25D366",
    color: "#fff", border: "none", fontSize: 16, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
  },

  // ── MITM PANEL — wider ──
  mitmPanel: {
    width: 380,           // ← increased from 280
    minWidth: 320,
    display: "flex", flexDirection: "column",
    background: "#fff", borderLeft: "1px solid #e9edef",
    overflow: "hidden", flexShrink: 0,
  },
  mitmHeader: {
    padding: "14px 16px", background: "#b71c1c",
    color: "#fff", flexShrink: 0,
  },
  mitmTitle: { fontWeight: 700, fontSize: 15 },
  mitmSub: { fontSize: 12, opacity: 0.85, marginTop: 2 },
  mitmBody: {
    flex: 1, overflowY: "auto",
    padding: 12, display: "flex", flexDirection: "column", gap: 12,
  },
  mitmEmpty: { fontSize: 13, color: "#999", textAlign: "center", marginTop: 40, lineHeight: 1.8 },
  mitmCard: {
    borderRadius: 10, border: "1px solid #e9edef",
    overflow: "hidden", background: "#fafafa",
  },
  mitmCardHeader: {
    display: "flex", justifyContent: "space-between", alignItems: "center",
    padding: "8px 12px", background: "#ffcdd2",
  },
  mitmCardType: { fontSize: 13, fontWeight: 700, color: "#b71c1c" },
  mitmCardTime: { fontSize: 11, color: "#888" },
  mitmSection: { padding: "8px 12px 0", display: "flex", flexDirection: "column", gap: 3 },
  mitmLabel: {
    fontSize: 10, fontWeight: 700, color: "#888",
    textTransform: "uppercase", letterSpacing: "0.6px",
  },
  mitmValue: { fontSize: 13, color: "#333" },
  mitmCode: {
    fontFamily: "monospace", fontSize: 11, background: "#eee",
    padding: "3px 6px", borderRadius: 4, wordBreak: "break-all", color: "#333",
  },
  mitmPayload: {
    fontFamily: "monospace", fontSize: 10, background: "#1a1a2e",
    color: "#e0e0e0", padding: "8px 10px", borderRadius: 4,
    wordBreak: "break-all", lineHeight: 1.6, display: "block",
  },
  mitmExplain: {
    margin: "8px 12px 4px", padding: "8px 10px",
    background: "#fff3e0", borderLeft: "3px solid #ff9800",
    borderRadius: "0 6px 6px 0", fontSize: 12, color: "#555", lineHeight: 1.6,
  },
  mitmVerdict: {
    margin: "0 12px 12px", fontSize: 12,
    fontWeight: 700, color: "#b71c1c", paddingTop: 4,
  },
};