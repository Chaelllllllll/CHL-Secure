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
      }, 1000);
    });
  }

  const resetForm = document.getElementById('resetForm');
  if (resetForm) {
    resetForm.addEventListener('submit', async e => {
      e.preventDefault();
      const code = document.getElementById('code').value.trim();
      const newPassword = document.getElementById('newPass').value;
      if (!code || !newPassword) return;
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
