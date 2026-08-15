import pg from 'pg';

export type FlowFindBySignatureHashParams = {
	websiteId: string;
	signatureHash: string;
}

export type FlowFindBySignatureHashResult = {
	id: string;
	name: string;
	status: ('active' | 'suggested' | 'disabled' | 'deprecated');
}

export async function flowFindBySignatureHash(client: pg.Client | pg.Pool | pg.PoolClient, params: FlowFindBySignatureHashParams): Promise<FlowFindBySignatureHashResult[]> {
	const sql = `
	SELECT id, name, status FROM flows
	WHERE website_id = $1 AND signature_hash = $2 AND status <> 'deprecated'
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.signatureHash] })
		.then(res => res.rows.map(row => mapArrayToFlowFindBySignatureHashResult(row)));
}

function mapArrayToFlowFindBySignatureHashResult(data: any) {
	const result: FlowFindBySignatureHashResult = {
		id: data[0],
		name: data[1],
		status: data[2]
	}
	return result;
}