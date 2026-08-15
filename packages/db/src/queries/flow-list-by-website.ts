import pg from 'pg';

export type FlowListByWebsiteParams = {
	websiteId: string;
}

export type FlowListByWebsiteResult = {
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
	deprecated_at: Date | null;
	deprecated_by: string | null;
	deprecation_reason: string | null;
	created_at: Date;
	updated_at: Date;
}

export async function flowListByWebsite(client: pg.Client | pg.Pool | pg.PoolClient, params: FlowListByWebsiteParams): Promise<FlowListByWebsiteResult[]> {
	const sql = `
	SELECT id, website_id, session_id, name, description, ai_generated, status, tags,
	       step_start, step_end, mask_selectors, signature, signature_hash,
	       deprecated_at, deprecated_by, deprecation_reason, created_at, updated_at
	FROM flows WHERE website_id = $1 ORDER BY created_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToFlowListByWebsiteResult(row)));
}

function mapArrayToFlowListByWebsiteResult(data: any) {
	const result: FlowListByWebsiteResult = {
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
		deprecated_at: data[13] != null ? new Date(data[13]) : data[13],
		deprecated_by: data[14],
		deprecation_reason: data[15],
		created_at: new Date(data[16]),
		updated_at: new Date(data[17])
	}
	return result;
}