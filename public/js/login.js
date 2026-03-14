window.tailwind = window.tailwind || {};
window.tailwind.config = { darkMode: 'class' };

window.togglePass = function togglePass() {
  const p = document.getElementById('password');
  const icon = document.getElementById('eyeIcon');
  if (!p || !icon) return;
  p.type = p.type === 'password' ? 'text' : 'password';
  icon.innerHTML = p.type === 'password'
    ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>'
    : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L19 19"/>';
};

function showAlert(msg, type = 'error') {
  const el = document.getElementById('alert');
  if (!el) return;
  el.className = `mb-6 px-4 py-3 rounded-lg text-sm font-medium ${
    type === 'success'
      ? 'bg-green-900/50 border border-green-600/50 text-green-200'
      : 'bg-red-900/50 border border-red-600/50 text-red-200'
  }`;
  el.textContent = msg;
  el.classList.remove('hidden');
}

document.addEventListener('DOMContentLoaded', () => {
  if (localStorage.getItem('chl_token')) {
    window.location.href = '/dashboard.html';
    return;
  }

  const form = document.getElementById('loginForm');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('submitBtn');
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !password) {
      showAlert('Please fill in all fields.');
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<svg class="w-5 h-5 animate-spin mx-auto" fill="none" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" pathLength="1" class="opacity-25"/><path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/></svg> Signing in...';
    }

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json();

      if (!response.ok) {
        showAlert(data.error || 'Login failed. Please try again.');
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sign In Securely';
        }
        return;
      }

      localStorage.setItem('chl_token', data.token);
      localStorage.setItem('chl_user', JSON.stringify(data.user));
      window.location.href = '/dashboard.html';
    } catch (error) {
      showAlert('Network error. Make sure the server is running.');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Sign In Securely';
      }
    }
  });
});
