/**
 * build-stamp ท้ายทุกหน้า (DESIGN §6.4 · §6.6)
 *   hw-19a-c1ox9l · AI_MODE · commit สั้น · เวลา UTC · instance id (โหมด GPU)
 * ค่าอ่านจาก env ฝั่งเซิร์ฟเวอร์ตอน render · เวลา UTC เดินต่อในเบราว์เซอร์ (เห็นในทุกเฟรมของ GIF)
 */
import UtcClock from './UtcClock';

export function stampValues() {
  const tag = (process.env.STUDENT_TAG || 'hw-19a-c1ox9l').trim();
  const mode = (process.env.AI_MODE || 'mock').trim().toLowerCase();
  const commit = (process.env.GIT_COMMIT || 'dev').trim().slice(0, 7) || 'dev';
  const instance = (process.env.VAST_INSTANCE_ID || '').trim();
  return { tag, mode, commit, instance };
}

export default function BuildStamp() {
  const v = stampValues();
  const now = new Date().toISOString();
  return (
    <footer
      className="cc-stamp"
      data-testid="build-stamp"
      data-student-tag={v.tag}
      data-ai-mode={v.mode}
      data-commit={v.commit}
      data-instance={v.instance}
    >
      {v.tag} · {v.mode} · {v.commit} · <UtcClock initial={now} /> · {v.instance || 'local'}
    </footer>
  );
}
