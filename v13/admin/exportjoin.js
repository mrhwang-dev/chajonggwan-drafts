// "사이트 전체 JSON 내려받기"를 브라우저에서 이어 붙인다(관리자 화면과 시험이 함께 쓴다).
// 서버는 폴더마다 GitHub GraphQL 응답을 풀지 않고 그대로 넘긴다(요청 하나의 CPU를 Workers 무료 한도 10ms 안에 두려고).
// 여기서 그 조각들을 풀어 예전 서버 내려받기와 같은 꼴로 만든다:
//   { _안내, exported_at, exported_by, branch, pages, records, photos, other, broken, people, owner }
// 기록은 날짜(최근 먼저) → 제목 순. 너무 커서 GraphQL이 자른 파일(isTruncated)은 raws에 따로 받은 글자로 채우고,
// 그것도 없으면 broken에 적는다(조용히 빼지 않는다).

export const NOTICE = '차종관 홈페이지의 내용 전체입니다. 숨긴 항목과 남긴 말 원문까지 모두 들어 있으니 공개된 곳에 올리지 마세요. 사진 원본은 주간 드라이브 백업 zip에 있습니다.';

// 조각 이름 → 저장소 폴더
export const dirPath = dir => (dir === 'top' ? 'content' : `content/${dir}`);

// 조각 하나(GraphQL 응답 글자) → [{ path, text, truncated }]. 응답이 오류면 던진다(그 조각만 다시 받는다)
export function filesOf(dir, text) {
  const j = typeof text === 'string' ? JSON.parse(text) : text;
  if (j?.errors?.length) throw new Error('GitHub GraphQL: ' + j.errors.map(e => e.message).join('; '));
  const tree = j?.data?.repository?.object;
  if (!tree || !Array.isArray(tree.entries)) throw new Error(`${dirPath(dir)} 폴더를 읽지 못했습니다`);
  const out = [];
  for (const e of tree.entries) {
    if (e.type !== 'blob' || !e.name.endsWith('.json')) continue;
    const o = e.object || {};
    if (typeof o.text !== 'string' && !o.isTruncated) continue;
    out.push({ path: `${dirPath(dir)}/${e.name}`, text: o.isTruncated ? null : o.text, truncated: !!o.isTruncated });
  }
  return out;
}

// 잘려서 따로 받아야 하는 파일 경로들
export const truncatedPaths = (dir, text) => filesOf(dir, text).filter(f => f.truncated).map(f => f.path);

const RECORD = /^content\/records\/\d{4}\/\d{4}-\d{2}(?:-\d{2})?-[0-9a-f]{6}\.json$/;
const TOP = /^content\/([a-z]+)\.json$/;

// manifest: GET export의 답. parts: { 조각 이름: 응답 글자 }. raws: { 경로: 글자 }(잘린 파일). pages: 쪽 파일 이름 목록
export function joinExport(manifest, parts, raws = {}, now = new Date(), depthProblems) {
  const pageNames = new Set(manifest.page_files || ['story', 'now', 'npo', 'orgs', 'career', 'love', 'support', 'work', 'profile', 'press', 'talks', 'gear']);
  const pages = {}, records = [], photos = [], other = {}, broken = [];
  for (const dir of manifest.dirs) {
    for (const f of filesOf(dir, parts[dir])) {
      const text = f.truncated ? raws[f.path] : f.text;
      if (typeof text !== 'string') { broken.push(f.path); continue; }
      let d;
      try { d = JSON.parse(text); } catch { broken.push(f.path); continue; }
      // 브라우저에서 날짜 정렬과 전체 파일 직렬화 전에 검사한다.
      if (!d || typeof d !== 'object' || Array.isArray(d) || depthProblems?.(d).length) { broken.push(f.path); continue; }
      const top = f.path.match(TOP);
      if (RECORD.test(f.path)) records.push(d);
      else if (f.path.startsWith('content/photos/')) photos.push(d);
      else if (top && pageNames.has(top[1])) pages[top[1]] = d;
      else other[f.path.slice('content/'.length, -'.json'.length)] = d;
    }
  }
  records.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.title).localeCompare(String(b.title)));
  return {
    _안내: NOTICE,
    exported_at: now.toISOString(), exported_by: manifest.exported_by, branch: manifest.branch,
    pages, records, photos, other, broken,
    people: manifest.people, owner: manifest.owner
  };
}
