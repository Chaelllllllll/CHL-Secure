window.tailwind = window.tailwind || {};
window.tailwind.config = { darkMode: 'class' };

let registeredEmail = '';
let digits = [];

function showAlert(id, msg, type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = `mb-4 px-4 py-3 rounded-lg text-sm font-medium ${
    type === 'success'
      ? 'bg-green-900 bg-opacity-50 border border-green-600 text-green-300'
      : 'bg-red-900 bg-opacity-50 border border-red-600 text-red-300'
  }`;
  el.textContent = msg;
  el.classList.remove('hidden');
}

window.resendCode = function resendCode() {
  if (!registeredEmail) return;
  alert('Please register again to receive a new code.');
  const verifyStep = document.getElementById('verifyStep');
  const registerStep = document.getElementById('registerStep');
  if (verifyStep) verifyStep.classList.add('hidden');
  if (registerStep) registerStep.classList.remove('hidden');
};

document.addEventListener('DOMContentLoaded', () => {
  const regPassword = document.getElementById('regPassword');
  if (regPassword) {
    regPassword.addEventListener('input', function () {
      const v = this.value;
      const strength = [v.length >= 8, /[A-Z]/.test(v), /[0-9]/.test(v), /[^a-zA-Z0-9]/.test(v)];
      const colors = ['bg-red-500', 'bg-orange-500', 'bg-yellow-500', 'bg-green-500'];
      for (let i = 0; i < 4; i++) {
        const el = document.getElementById('s' + (i + 1));
        if (!el) continue;
        el.className = 'h-1 rounded-full ' + (strength.slice(0, i + 1).every(Boolean) ? colors[i] : 'bg-slate-700');
      }
    });
  }

  const toggleRegBtn = document.getElementById('toggleRegPassword');
  if (toggleRegBtn) {
    toggleRegBtn.addEventListener('click', () => {
      const pwd = document.getElementById('regPassword');
      const eyeOpen = document.getElementById('eyeOpen');
      const eyeClosed = document.getElementById('eyeClosed');
      if (!pwd) return;
      if (pwd.type === 'password') {
        pwd.type = 'text';
        if (eyeOpen) eyeOpen.style.display = 'none';
        if (eyeClosed) eyeClosed.style.display = 'inline-block';
        toggleRegBtn.setAttribute('aria-label', 'Hide password');
      } else {
        pwd.type = 'password';
        if (eyeOpen) eyeOpen.style.display = 'inline-block';
        if (eyeClosed) eyeClosed.style.display = 'none';
        toggleRegBtn.setAttribute('aria-label', 'Show password');
      }
    });
  }

  const registerForm = document.getElementById('registerForm');
  if (registerForm) {
    registerForm.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = document.getElementById('regBtn');
      const username = document.getElementById('username').value.trim();
      const email = document.getElementById('regEmail').value.trim();
      const password = document.getElementById('regPassword').value;
      if (!username || !email || !password) {
        showAlert('regAlert', 'Please fill in all fields.');
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Creating account...';
      }
      try {
        const r = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, username, password })
        });
        const d = await r.json();
        if (!r.ok) {
          showAlert('regAlert', d.error || 'Registration failed.');
          if (btn) {
            btn.disabled = false;
            btn.textContent = 'Create account';
          }
          return;
        }
        registeredEmail = email;
        const sentTo = document.getElementById('sentTo');
        if (sentTo) sentTo.textContent = email;
        document.getElementById('registerStep').classList.add('hidden');
        document.getElementById('verifyStep').classList.remove('hidden');
        if (digits[0]) digits[0].focus();
        if (d && d.api_key) {
          try { navigator.clipboard.writeText(d.api_key); } catch (e) {}
          const vAlert = document.getElementById('verifyAlert');
          if (vAlert) {
            vAlert.className = 'mb-4 px-4 py-3 rounded-lg text-sm font-medium bg-green-900 bg-opacity-50 border border-green-600 text-green-300';
            vAlert.textContent = 'Your admin API key (copied to clipboard): ' + d.api_key;
            vAlert.classList.remove('hidden');
          }
        }
      } catch (err) {
        showAlert('regAlert', 'Network error. Is the server running?');
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Create account';
        }
      }
    });
  }

  digits = Array.from(document.querySelectorAll('.code-digit'));
  digits.forEach((d, i) => {
    d.addEventListener('input', () => {
      if (d.value && i < digits.length - 1) digits[i + 1].focus();
    });
    d.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !d.value && i > 0) digits[i - 1].focus();
    });
    d.addEventListener('paste', e => {
      const paste = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
      paste.split('').forEach((ch, idx) => { if (digits[idx]) digits[idx].value = ch; });
      if (digits[paste.length - 1]) digits[paste.length - 1].focus();
      e.preventDefault();
    });
  });

  const verifyForm = document.getElementById('verifyForm');
  if (verifyForm) {
    verifyForm.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = document.getElementById('verifyBtn');
      const code = digits.map(d => d.value).join('');
      if (code.length !== 6) {
        showAlert('verifyAlert', 'Enter the full 6-digit code.');
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Verifying...';
      }
      try {
        const r = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: registeredEmail, code })
        });
        const d = await r.json();
        if (!r.ok) {
          showAlert('verifyAlert', d.error || 'Verification failed.');
          if (btn) {
            btn.disabled = false;
            btn.textContent = 'Verify email';
          }
          return;
        }
        showAlert('verifyAlert', 'Email verified! Redirecting to login...', 'success');
        setTimeout(() => window.location.href = '/', 2000);
      } catch (err) {
        showAlert('verifyAlert', 'Network error.');
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Verify email';
        }
      }
    });
  }
});
