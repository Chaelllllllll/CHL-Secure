window.tailwind = window.tailwind || {};
window.tailwind.config = { darkMode: 'class' };

let userEmail = '';

function showAlert(msg, type = 'error') {
  const el = document.getElementById('alert');
  if (!el) return;
  el.className = `mb-4 px-4 py-3 rounded-lg text-sm font-medium ${
    type === 'success'
      ? 'bg-green-900 bg-opacity-50 border border-green-600 text-green-300'
      : 'bg-red-900 bg-opacity-50 border border-red-600 text-red-300'
  }`;
  el.textContent = msg;
  el.classList.remove('hidden');
}

document.addEventListener('DOMContentLoaded', () => {
  const codeInput = document.getElementById('code');
  const newPassInput = document.getElementById('newPass');
  const resetBtn = document.getElementById('resetBtn');

  function updateResetState() {
    const codeVal = codeInput ? codeInput.value.trim() : '';
    const passVal = newPassInput ? newPassInput.value : '';
    if (newPassInput) newPassInput.disabled = !(codeVal.length >= 6);
    if (resetBtn) resetBtn.disabled = !(codeVal.length >= 6 && passVal.length >= 8);
  }

  if (codeInput) codeInput.addEventListener('input', updateResetState);
  if (newPassInput) newPassInput.addEventListener('input', updateResetState);
  const forgotForm = document.getElementById('forgotForm');
  if (forgotForm) {
    forgotForm.addEventListener('submit', async e => {
      e.preventDefault();
      const email = document.getElementById('email').value.trim();
      if (!email) return;
      const r = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const d = await r.json();
      userEmail = email;
      showAlert(d.message || 'Code sent.', 'success');
      setTimeout(() => {
        document.getElementById('step1').classList.add('hidden');
        document.getElementById('step2').classList.remove('hidden');
        if (codeInput) codeInput.value = '';
        if (newPassInput) newPassInput.value = '';
        updateResetState();
        if (codeInput) codeInput.focus();
      }, 1000);
    });
  }

  const resetForm = document.getElementById('resetForm');
  if (resetForm) {
    resetForm.addEventListener('submit', async e => {
      e.preventDefault();
      const code = document.getElementById('code').value.trim();
      const newPassword = document.getElementById('newPass').value;
      if (!userEmail) { showAlert('Please request a reset code first.'); return; }
      if (!code) { showAlert('Enter the 6-digit reset code sent to your email.'); return; }
      if (code.length < 6) { showAlert('Invalid code format.'); return; }
      if (!newPassword || newPassword.length < 8) { showAlert('Password must be at least 8 characters.'); return; }
      const r = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, code, newPassword })
      });
      const d = await r.json();
      if (!r.ok) {
        showAlert(d.error || 'Reset failed.');
        return;
      }
      showAlert('Password reset! Redirecting...', 'success');
      setTimeout(() => window.location.href = '/', 1500);
    });
  }
});
