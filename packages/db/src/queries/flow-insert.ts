import pg from 'pg';

export type FlowInsertParams = {
	websiteId: string;
	sessionId: string;
	name: string;
	description: string | null;
	aiGenerated: boolean;
	status: string;
	tags: string[];
	stepStart: number | null;
	stepEnd: number | null;
	maskSelectors: string[];
	signature: string;
	signatureHash: string;
}

export type FlowInsertResult = {
	id: string;
	website_id: string;
	session_id: string;
	name: string;
	description: string | null;
	ai_generated: boolean;
	status: ('active' | 'suggested' | 'disabled' | 'deprecated');
	tags: string[];
	step_start: number | null;
	step_end: number | null;
	mask_selectors: string[];
	signature: string;
	signature_hash: string;
	created_at: Date;
	updated_at: Date;
}

export async function flowInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: FlowInsertParams): Promise<FlowInsertResult> {
	const sql = `
	INSERT INTO flows (website_id, session_id, name, description, ai_generated, status, tags,
	                   step_start, step_end, mask_selectors, signature, signature_hash)
	VALUES ($1, $2, $3, $4, $5, $6, $7,
	        $8, $9, $10, $11, $12)
	RETURNING id, website_id, session_id, name, description, ai_generated, status, tags,
	          step_start, step_end, mask_selectors, signature, signature_hash, created_at, updated_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.sessionId, params.name, params.description, params.aiGenerated, params.status, [...params.tags], params.stepStart, params.stepEnd, [...params.maskSelectors], params.signature, params.signatureHash] })
		.then(res => mapArrayToFlowInsertResult(res.rows[0]));
}

function mapArrayToFlowInsertResult(data: any) {
	const result: FlowInsertResult = {
		id: data[0],
		website_id: data[1],
		session_id: data[2],
		name: data[3],
		description: data[4],
		ai_generated: data[5] != null ? Boolean(data[5]) : data[5],
		status: data[6],
		tags: data[7],
		step_start: data[8],
		step_end: data[9],
		mask_selectors: data[10],
		signature: data[11],
		signature_hash: data[12],
		created_at: new Date(data[13]),
		updated_at: new Date(data[14])
	}
	return result;
}