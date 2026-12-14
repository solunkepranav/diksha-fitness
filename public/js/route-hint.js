(() => {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  let bootView = '';
  if (path === '/app' || path.startsWith('/app/') || view === 'client') {
    bootView = 'client';
  } else if (path === '/admin' || view === 'admin') {
    bootView = 'admin';
  } else if (path === '/login' || path === '/join' || path === '/signup' || path === '/verify-email' || path === '/reset-password' || view === 'auth') {
    bootView = 'auth';
  }

  if (bootView) {
    document.documentElement.dataset.bootView = bootView;
    if (bootView === 'client' || bootView === 'admin') {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/styles-app.css?v=11';
      link.dataset.appStyles = '1';
      document.head.appendChild(link);
    }
  }
})();
