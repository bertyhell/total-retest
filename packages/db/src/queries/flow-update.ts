import pg from 'pg';

export type FlowUpdateData = {
	name: string;
	description: string | null;
	tags: string[];
	maskSelectors: string[];
}

export type FlowUpdateParams = {
	id: string;
}

export type FlowUpdateResult = {
	id: string;
	name: string;
	description: string | null;
	tags: string[];
	mask_selectors: string[];
	ai_generated: boolean;
	updated_at: Date;
}

export async function flowUpdate(client: pg.Client | pg.Pool | pg.PoolClient, data: FlowUpdateData, params: FlowUpdateParams): Promise<FlowUpdateResult> {
	const sql = `
	UPDATE flows
	SET name = $1, description = $2, tags = $3,
	    mask_selectors = $4, ai_generated = false, updated_at = now()
	WHERE id = $5
	RETURNING id, name, description, tags, mask_selectors, ai_generated, updated_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.name, data.description, [...data.tags], [...data.maskSelectors], params.id] })
		.then(res => mapArrayToFlowUpdateResult(res.rows[0]));
}

function mapArrayToFlowUpdateResult(data: any) {
	const result: FlowUpdateResult = {
		id: data[0],
		name: data[1],
		description: data[2],
		tags: data[3],
		mask_selectors: data[4],
		ai_generated: data[5] != null ? Boolean(data[5]) : data[5],
		updated_at: new Date(data[6])
	}
	return result;
}