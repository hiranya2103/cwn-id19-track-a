/**
 * /login (FR-01 · DESIGN §6.4 · §6.6) · การ์ดกลางจอ
 * data-testid: login-username · login-password · login-submit · login-error
 */
import Logo from '../_cc/Logo';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';

type SP = Promise<Record<string, string | string[] | undefined>>;

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? '';
}

export default async function LoginPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const next = one(sp.next);
  const initialError =
    one(sp.error) === '1'
      ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'
      : one(sp.denied) === '1'
        ? 'บัญชีนี้ไม่มีสิทธิ์เปิดหน้านั้น กรุณาเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์'
        : '';
  return (
    <main className="cc-login-wrap">
      <div className="cc-card cc-login">
        <div className="cc-login-head">
          <Logo />
          <div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>CoolerCheck</div>
            <div className="cc-muted">ตรวจภาพตู้แช่น้ำอัดลม · เข้าสู่ระบบ</div>
          </div>
        </div>
        <LoginForm next={next} initialError={initialError} />
      </div>
    </main>
  );
}
