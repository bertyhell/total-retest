import pg from 'pg';

export type ScreenshotInsertParams = {
	resultId: string;
	stepIndex: number;
	kind: string;
	path: string;
	width: number | null;
	height: number | null;
	sha256: string;
	diffPixels: number | null;
	diffRatio: number | null;
}

export type ScreenshotInsertResult = {
	id: string;
	result_id: string;
	step_index: number;
	kind: ('actual' | 'diff');
	path: string;
	sha256: string;
}

export async function screenshotInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: ScreenshotInsertParams): Promise<ScreenshotInsertResult> {
	const sql = `
	INSERT INTO screenshots (result_id, step_index, kind, path, width, height,
	                        sha256, diff_pixels, diff_ratio)
	VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	ON CONFLICT (result_id, step_index, kind) DO UPDATE SET
	  path = EXCLUDED.path, width = EXCLUDED.width, height = EXCLUDED.height,
	  sha256 = EXCLUDED.sha256, diff_pixels = EXCLUDED.diff_pixels, diff_ratio = EXCLUDED.diff_ratio
	RETURNING id, result_id, step_index, kind, path, sha256
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.resultId, params.stepIndex, params.kind, params.path, params.width, params.height, params.sha256, params.diffPixels, params.diffRatio] })
		.then(res => mapArrayToScreenshotInsertResult(res.rows[0]));
}

function mapArrayToScreenshotInsertResult(data: any) {
	const result: ScreenshotInsertResult = {
		id: data[0],
		result_id: data[1],
		step_index: data[2],
		kind: data[3],
		path: data[4],
		sha256: data[5]
	}
	return result;
}