export function LoginRequiredNotice({ returnTo }: { returnTo: string }) {
  return (
    <div className="login-required-notice" role="alert">
      <span>Bạn cần đăng nhập để thêm sản phẩm vào giỏ hàng.</span>
      <a className="btn btn-primary btn-sm" href={`/login?next=${encodeURIComponent(returnTo)}`}>
        Đăng nhập
      </a>
    </div>
  );
}
