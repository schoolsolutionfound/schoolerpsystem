import { useUserStore } from '../../../../store/useUserStore';

/**
 * Indian-Rupee currency with fixed 2 decimal places, preserving numeric sign.
 */
export function formatCurrency(amount: number): string {
  const isNegative = amount < 0;
  const formatted = Math.abs(amount).toFixed(2);
  return isNegative ? `-₹${formatted}` : `₹${formatted}`;
}

/** Institution display name from the user store, with fallback. */
export function getInstitutionName(): string {
  const userStore = useUserStore.getState();
  return userStore.institutionName || userStore.schoolName || '—';
}

/**
 * expo-print ignores the html on web and prints the page on screen. Print the
 * report from a hidden frame instead; the browser offers "Save as PDF" and
 * names the file after the report.
 */
export function printHtmlOnWeb(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    frame.onload = () => {
      const target = frame.contentWindow;
      if (!target) {
        frame.remove();
        reject(new Error('Your browser blocked the PDF. Allow pop-ups for this site and try again.'));
        return;
      }
      const pageTitle = document.title;
      const reportTitle = frame.contentDocument?.title;
      let done = false;
      const cleanUp = () => {
        if (done) return;
        done = true;
        document.title = pageTitle;
        setTimeout(() => frame.remove(), 1000);
      };
      target.addEventListener('afterprint', cleanUp);
      setTimeout(cleanUp, 120000);
      if (reportTitle) document.title = reportTitle;
      target.focus();
      target.print();
      resolve();
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
