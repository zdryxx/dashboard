import { buildZipArchive } from './zipBuilder';

export interface ProjectFile {
  path: string;
  folder: string;
  fileName: string;
  language: 'xml' | 'xaml' | 'csharp';
  content: string;
  lineCount: number;
}

const rawModules = import.meta.glob<string>('/MonDashboard/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const FOLDER_ORDER: Record<string, number> = {
  'MonDashboard': 0,
  'MonDashboard/Models': 1,
  'MonDashboard/Services': 2,
  'MonDashboard/ViewModels': 3,
  'MonDashboard/Views': 4,
};

function detectLanguage(fileName: string): 'xml' | 'xaml' | 'csharp' {
  if (fileName.endsWith('.cs')) return 'csharp';
  if (fileName.endsWith('.xaml')) return 'xaml';
  return 'xml';
}

const ROOT_FILE_ORDER: Record<string, number> = {
  'MonDashboard.csproj': 0,
  'app.manifest': 1,
  'App.xaml': 2,
  'App.xaml.cs': 3,
  'MainWindow.xaml': 4,
  'MainWindow.xaml.cs': 5,
};

export const MON_DASHBOARD_FILES: ProjectFile[] = Object.entries(rawModules)
  .map(([rawPath, content]) => {
    const cleanPath = rawPath.replace(/^\/+/, '');
    const segments = cleanPath.split('/');
    const fileName = segments[segments.length - 1];
    const folder = segments.slice(0, -1).join('/');
    return {
      path: cleanPath,
      folder,
      fileName,
      language: detectLanguage(fileName),
      content,
      lineCount: content.split('\n').length,
    };
  })
  .sort((a, b) => {
    const orderA = FOLDER_ORDER[a.folder] ?? 99;
    const orderB = FOLDER_ORDER[b.folder] ?? 99;
    if (orderA !== orderB) return orderA - orderB;
    if (a.folder === 'MonDashboard') {
      const rootA = ROOT_FILE_ORDER[a.fileName] ?? 99;
      const rootB = ROOT_FILE_ORDER[b.fileName] ?? 99;
      if (rootA !== rootB) return rootA - rootB;
    }
    return a.fileName.localeCompare(b.fileName);
  });

export function triggerProjectZipDownload(): number {
  const bytes = buildZipArchive(
    MON_DASHBOARD_FILES.map((file) => ({
      path: file.path,
      content: file.content,
    }))
  );

  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'MonDashboard.zip';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return MON_DASHBOARD_FILES.length;
}
