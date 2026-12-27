import { useState } from "react";
import { getAiToken } from "../../firebase";
import styles from "./NaturalTaskInput.module.css";
import { formatInZone, fromZonedInputValue } from "../../utils/date";
import StarIcon from "../StarIcon/StarIcon";
import VoiceInput from "../VoiceInput/VoiceInput.jsx";

// サーバーのエラーコードごとの案内（内部の原因は画面に出さない）
const ERROR_MESSAGES = {
    UNAUTHORIZED: "ログインが必要です。再ログインしてからお試しください。",
    SESSION_EXPIRED: "ログインの有効期限が切れました。再ログインしてください。",
    BAD_REQUEST: "入力が長すぎるか、内容を読み取れませんでした。短くして再度お試しください。",
    NOT_CONFIGURED: "現在この機能は利用できません。通常のタスク追加をご利用ください。",
    FUNCTION_NOT_FOUND: "現在この機能は利用できません。通常のタスク追加をご利用ください。",
    AUTH_UNAVAILABLE: "認証サーバーに接続できませんでした。しばらくしてから再度お試しください。",
    UNAVAILABLE: "現在混み合っています。しばらくしてから再度お試しください。",
    AI_BUSY: "AI の利用が集中しています。しばらくしてから再度お試しください。",
    OFFLINE: "インターネットに接続されていません。接続を確認してください。",
};

// AI が返す "YYYY-MM-DDTHH:mm" は設定タイムゾーンの時刻
const formatDateTime = (value, timeZone) => {
    if (!value) return "";
    return formatInZone(fromZonedInputValue(value, timeZone), timeZone, {
        year: "numeric", month: "long", day: "numeric", weekday: "short",
        hour: "2-digit", minute: "2-digit",
    });
};

// 自然言語からタスクを読み取り、利用者の確認後にだけ登録する
export default function NaturalTaskInput({ onAddTask, timeZone, weekStartsOn = 1, embedded = false, starIcon = "star", starName = "スター" }) {
    const [text, setText] = useState("");
    const [voiceSession, setVoiceSession] = useState(0);
    const [turns, setTurns] = useState([]); // AI との会話履歴（最初の依頼文・質問・回答）
    // これまでに分かった内容（タスク名・期限）。回答を元の依頼と結び付けるためにサーバーへ送り返す
    const [draft, setDraft] = useState(null);
    const [question, setQuestion] = useState("");
    const [proposal, setProposal] = useState(null); // { task, notes }
    const [status, setStatus] = useState("idle"); // idle | parsing | saving
    const [error, setError] = useState("");
    const [starred, setStarred] = useState(false);

    const reset = () => {
        setVoiceSession(value => value + 1);
        setText("");
        setTurns([]);
        setDraft(null);
        setQuestion("");
        setProposal(null);
        setError("");
        setStatus("idle");
        setStarred(false);
    };

    const handleParse = async (e) => {
        e.preventDefault();
        const input = text.trim();
        if (!input || status !== "idle") return;

        const nextTurns = [...turns, { role: "user", text: input }];
        setStatus("parsing");
        setError("");
        try {
            const token = await getAiToken();
            const response = await fetch("/.netlify/functions/parse-task", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...(token && { Authorization: `Bearer ${token}` }),
                },
                // 現在日時はサーバー側で設定タイムゾーンから求める
                body: JSON.stringify({ turns: nextTurns, draft, timeZone, weekStartsOn }),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                // 関数自体が見つからない（未デプロイ・ルーティング不備）場合は JSON が返らない
                if (response.status === 404 && !result.code) {
                    throw Object.assign(new Error("function not found"), { code: "FUNCTION_NOT_FOUND" });
                }
                throw Object.assign(new Error(result.error), { code: result.code, serverMessage: result.error });
            }

            setText("");
            setDraft(result.draft ?? null);
            if (result.status === "need_info") {
                setTurns([...nextTurns, { role: "model", text: result.question }]);
                setQuestion(result.question);
            } else {
                setTurns(nextTurns);
                setQuestion("");
                // ここでは登録しない。確認画面で「追加する」を押したときだけ onAddTask を呼ぶ
                setProposal({ task: result.task, notes: result.notes ?? [] });
            }
        } catch (err) {
            console.error("[parse-task] 解析エラー", { code: err.code ?? "NETWORK" });
            if (!err.code && !navigator.onLine) err.code = "OFFLINE";
            // 利用上限・入力不備はサーバーのメッセージ（待ち時間・上限値を含む）をそのまま表示する
            const useServerMessage = (err.code === "RATE_LIMITED" || err.code === "BAD_REQUEST" || err.code === "AI_FAILED") && err.serverMessage;
            setError(useServerMessage
                ? err.serverMessage
                : ERROR_MESSAGES[err.code] ?? "読み取りに失敗しました。通信状況を確認して、もう一度お試しください。");
        } finally {
            setStatus("idle");
        }
    };

    const handleConfirm = async () => {
        if (!proposal || status !== "idle") return;
        setStatus("saving");
        const ok = await onAddTask({ ...proposal.task, starred, createdAt: new Date(), completed: false });
        if (ok === false) {
            setStatus("idle");
            return;
        }
        reset();
    };

    // 修正：提案を破棄して、追加の指示を入力できるようにする
    const handleRevise = () => {
        const { task } = proposal;
        setProposal(null);
        setQuestion("どこを修正しますか？（例：期限は金曜の18時）");
        // 現在の解釈を下書きとして引き継ぎ、指示された部分だけを変更する
        setDraft({ taskName: task.taskName, deadline: task.deadline });
        setTurns(prev => [...prev, {
            role: "model",
            text: `タスク「${task.taskName}」、期限 ${task.deadline} と解釈しました。どこを修正しますか？`,
        }]);
    };


    const busy = status !== "idle";

    return (
        <section className={`${styles.container} ${embedded ? styles.embedded : ""}`} aria-label="文章でタスクを追加">
            {!proposal && (
                <form onSubmit={handleParse} className={styles.form}>
                    {question && <p className={styles.question} role="status">{question}</p>}
                    <div className={styles.row}>
                        <div className={styles.inputGroup}>
                        <textarea
                            className={styles.input}
                            rows={4}
                            aria-describedby="ai-data-notice"
                            maxLength={1000}
                            value={text}
                            onChange={e => setText(e.target.value)}
                            placeholder={question ? "回答を入力" : "例：来週の月曜日までに履歴書を完成させる"}
                            aria-label={question ? "質問への回答" : "タスクを文章で入力"}
                            disabled={busy}
                        />
                        {!busy && <VoiceInput key={voiceSession} value={text} onChange={value => setText(value.slice(0, 1000))} />}
                        </div>
                        <p id="ai-data-notice" className={styles.notice}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                <circle cx="12" cy="12" r="10" /><path d="M12 11v5M12 7.5v.1" />
                            </svg>
                            入力内容は外部AIサービス（Google Gemini API）に送信されます。個人情報や機密情報の入力はお控えください。
                        </p>
                        <button className={styles.primaryBtn} type="submit" disabled={busy || !text.trim()}>
                            {status === "parsing" ? "読み取り中…" : question ? "回答" : "AIでタスクを作成"}
                        </button>
                    </div>
                    {turns.length > 0 && (
                        <button type="button" className={styles.textBtn} onClick={reset} disabled={busy}>
                            やり直す
                        </button>
                    )}
                </form>
            )}

            {proposal && (
                <div className={styles.confirm} role="dialog" aria-label="登録内容の確認">
                    <p className={styles.confirmTitle}>この内容で追加しますか？</p>
                    <dl className={styles.fields}>
                        <dt>タスク</dt><dd>{proposal.task.taskName}</dd>
                        <dt>期限</dt><dd>{formatDateTime(proposal.task.deadline, timeZone)}</dd>
                        {proposal.task.startDate && (<><dt>開始</dt><dd>{formatDateTime(proposal.task.startDate, timeZone)}</dd></>)}
                        {proposal.task.description && (<><dt>メモ</dt><dd>{proposal.task.description}</dd></>)}
                        {proposal.task.tags.length > 0 && (<><dt>タグ</dt><dd>{proposal.task.tags.join("、")}</dd></>)}
                    </dl>
                    {proposal.notes.length > 0 && (
                        <ul className={styles.notes}>
                            {proposal.notes.map((note, i) => <li key={i}>{note}</li>)}
                        </ul>
                    )}
                    <button
                        type="button"
                        className={`${styles.starOption} ${starred ? styles.starOptionActive : ""}`}
                        onClick={() => setStarred(value => !value)}
                        aria-label={`${starName}を${starred ? "外す" : "付ける"}`}
                        aria-pressed={starred}
                        title={`${starName}を${starred ? "外す" : "付ける"}`}
                    >
                        <StarIcon name={starIcon} active={starred} size={20} />
                    </button>
                    <div className={styles.actions}>
                        <button type="button" className={styles.textBtn} onClick={reset} disabled={busy}>キャンセル</button>
                        <button type="button" className={styles.secondaryBtn} onClick={handleRevise} disabled={busy}>修正する</button>
                        <button type="button" className={styles.primaryBtn} onClick={handleConfirm} disabled={busy}>
                            {status === "saving" ? "追加中…" : "追加する"}
                        </button>
                    </div>
                </div>
            )}

            {error && <p className={styles.error} role="alert">{error}</p>}
        </section>
    );
}
