export interface paths {
    "/help": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getHelp"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ping": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ping"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/capabilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getCapabilities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/context": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getContext"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/views": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listViews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/workspace/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["searchWorkspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/workspaces": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listWorkspaces"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/workspace/entries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["createWorkspaceEntry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/documents/{documentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getDocument"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/documents/{documentId}/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["searchDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/documents/{documentId}/proposals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["submitProposal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/review-submissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["submitReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/annotations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAnnotations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/annotations/{annotationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAnnotation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/annotations/{annotationId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["addAnnotationMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reviews/{reviewId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getReview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reviews/{reviewId}/comments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["addReviewComment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reviews/{reviewId}/reapply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["reapplyReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reviews/{reviewId}/discard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["discardReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/proposals/{packetId}/retract": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["retractProposal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/reviews/{reviewId}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["waitForReviewEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/citations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["queryCitations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/citations/render": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["renderCitations"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/macros": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listMacros"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/figures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["queryFigures"];
        put?: never;
        post: operations["saveFigure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/lint": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["lintDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/zotero/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["searchZoteroItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/zotero/items/{itemKey}/extractions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getZoteroExtractions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/zotero/imports/identifier": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["importZoteroIdentifier"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/zotero/imports/url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["importZoteroUrl"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        DocumentRevision: {
            sha256: string;
        };
        ReviewState: "active" | "resolved-awaiting-save" | "completed" | "cleared" | "invalidated";
        ReviewSummary: {
            reviewId: string;
            state: components["schemas"]["ReviewState"];
            generation: number;
            unresolvedChunks: number;
            packetCount: number;
        };
        ReviewComment: {
            text: string;
            createdAt: string;
        };
        EditorViewSummary: {
            viewId: string;
            windowId: string;
            leafId: string;
            focused: boolean;
            active: boolean;
        };
        DocumentSummary: {
            documentId: string;
            uri: string;
            path: string;
            name: string;
            type: "markdown" | "code";
            dirty: boolean;
            revision: components["schemas"]["DocumentRevision"];
            lineCount: number;
            byteLength: number;
            views: components["schemas"]["EditorViewSummary"][];
            crossReferences?: "quarto" | "pandoc-crossref";
            review?: components["schemas"]["ReviewSummary"];
        };
        EditorContext: {
            focusedView?: components["schemas"]["FocusedViewSummary"];
            focusedDocument?: components["schemas"]["DocumentSummary"];
            openDocuments: components["schemas"]["DocumentSummary"][];
        };
        ReadDocumentResponse: {
            documentId: string;
            attached: boolean;
            side: "working" | "reference";
            revision: components["schemas"]["DocumentRevision"];
            reviewGeneration: number;
            range: {
                startLine: number;
                endLine: number;
                totalLines: number;
            };
            content: string;
            truncated: boolean;
        };
        ProposalClaim: {
            description: string;
            patch: string;
            addressesAnnotationIds?: string[];
        };
        SubmitProposalRequest: {
            baselineSha256: string;
            expectedReviewGeneration: number;
            clientRequestId: string;
            claims: components["schemas"]["ProposalClaim"][];
        };
        SubmitProposalResponse: {
            packetId: string;
            packetIds: string[];
            reviewId: string;
            documentId: string;
            documentRevision: components["schemas"]["DocumentRevision"];
            reviewGeneration: number;
            unresolvedChunks: number;
            state: components["schemas"]["ReviewState"];
        };
        AgentError: {
            code: "APP_NOT_RUNNING" | "PROTOCOL_MISMATCH" | "UNAUTHORIZED" | "NO_FOCUSED_DOCUMENT" | "DOCUMENT_NOT_FOUND" | "DOCUMENT_CLOSED" | "DOCUMENT_UNREADABLE" | "COLLABORATION_STATE_UNREADABLE" | "REVISION_MISMATCH" | "REVIEW_GENERATION_MISMATCH" | "REVIEW_NOT_FOUND" | "REVIEW_INVALIDATED" | "REVIEW_NOT_INVALIDATED" | "PATCH_INVALID" | "PATCH_NOT_APPLICABLE" | "CLAIM_NOT_ATOMIC" | "PACKET_NOT_RETRACTABLE" | "PROPOSAL_NOT_FOUND" | "CHUNK_NOT_FOUND" | "ANNOTATION_NOT_FOUND" | "ANNOTATION_GENERATION_MISMATCH" | "ANNOTATION_RESOLVED" | "ANNOTATION_ORPHANED" | "ANNOTATION_OWNER_ONLY" | "IDEMPOTENCY_CONFLICT" | "REQUEST_TOO_LARGE" | "REQUEST_BODY_TIMEOUT" | "SEARCH_TIMEOUT" | "METHOD_NOT_FOUND" | "INVALID_PARAMS" | "PERSISTENCE_FAILED" | "INTERNAL_ERROR" | "CITATION_DATABASE_NOT_LOADED" | "CITATION_NOT_FOUND" | "CITATION_STYLE_NOT_LOADED" | "FIGURE_NOT_FOUND" | "FIGURES_DIRECTORY_NOT_FOUND" | "FIGURE_ALREADY_EXISTS" | "SKILLS_NOT_CONFIGURED" | "SKILL_NOT_FOUND" | "FILE_UNREADABLE" | "MACROS_UNAVAILABLE" | "WORKSPACE_NOT_FOUND" | "WORKSPACE_OUTSIDE_SCOPE" | "WORKSPACE_ENTRY_EXISTS" | "DUPLICATE_CLAIM" | "BASELINE_MISMATCH" | "ZOTERO_UNAVAILABLE" | "ZOTERO_SOURCE_NOT_IDENTIFIED" | "ZOTERO_REQUEST_FAILED";
            message: string;
            documentId?: string;
            expected?: components["schemas"]["DocumentRevision"];
            actual?: components["schemas"]["DocumentRevision"];
            reviewId?: string;
            reviewGeneration?: number;
            conflictingClaimIndices?: number[];
            remediation?: components["schemas"]["ZoteroSourceRemediation"];
            database?: components["schemas"]["CitationDatabaseNotLoaded"];
            missingCitekeys?: string[];
        };
        AgentErrorResponse: {
            error: components["schemas"]["AgentError"];
        };
        AgentEvent: {
            event: "review.started" | "review.changed" | "review.resolved" | "review.commented" | "review.cleared" | "review.invalidated" | "review.completed" | "review.discarded" | "review.sidecar-error" | "proposal.applied" | "proposal.retracted" | "annotation.created" | "annotation.message-added" | "annotation.acted" | "annotation.target-changed" | "annotation.orphaned" | "annotation.resolved" | "annotation.reopened" | "annotation.deleted" | "annotation.proposal-linked";
            timestamp: string;
            reviewId?: string;
            documentId?: string;
            documentRevision?: components["schemas"]["DocumentRevision"];
            reviewGeneration?: number;
            unresolvedChunks?: number;
            annotationId?: string;
            annotationGeneration?: number;
            packetId?: string;
            chunkId?: string;
            comment?: string;
            message?: string;
            id?: string;
        };
        ReviewEventsResponse: {
            reviewId: string;
            status?: components["schemas"]["ReviewSummary"];
            events?: components["schemas"]["AgentEvent"][];
            timedOut?: boolean;
        };
        FocusedViewSummary: {
            viewId: string;
            windowId: string;
            leafId: string;
            documentId: string;
        };
        ViewSummary: {
            viewId: string;
            windowId: string;
            leafId: string;
            documentId?: string;
            focused: boolean;
            documents?: {
                documentId?: string;
                path: string;
            }[];
        };
        ViewsResponse: {
            views: components["schemas"]["ViewSummary"][];
        };
        WorkspaceSummary: {
            workspaceId: string;
            path: string;
        };
        WorkspacesResponse: {
            workspaces: components["schemas"]["WorkspaceSummary"][];
        };
        LoadedWorkspaceDocumentSummary: {
            documentId: string;
            workspaceId: string;
            uri: string;
            path: string;
            name: string;
            loaded: true;
            type: "markdown" | "code";
            dirty: boolean;
            revision: components["schemas"]["DocumentRevision"];
            lineCount: number;
            byteLength: number;
            views: components["schemas"]["EditorViewSummary"][];
            review?: components["schemas"]["ReviewSummary"];
        };
        UnloadedWorkspaceDocumentSummary: {
            documentId: string;
            workspaceId: string;
            uri: string;
            path: string;
            name: string;
            loaded: false;
        };
        WorkspaceDocumentSummary: components["schemas"]["LoadedWorkspaceDocumentSummary"] | components["schemas"]["UnloadedWorkspaceDocumentSummary"];
        WorkspaceDocumentsResponse: {
            workspaceId: string;
            documents: components["schemas"]["WorkspaceDocumentSummary"][];
            notListed: components["schemas"]["FolderNotListed"][];
        };
        WorkspaceFileEntry: {
            documentId: string;
            path: string;
            name: string;
            workspaceId: string;
            open: boolean;
            linkTarget?: string;
        };
        FolderNotListed: {
            path: string;
            cause: string;
        };
        WorkspaceFilesResponse: {
            files: components["schemas"]["WorkspaceFileEntry"][];
            notListed: components["schemas"]["FolderNotListed"][];
        };
        WorkspaceDirectoryEntry: {
            path: string;
            name: string;
            workspaceId: string;
            parent: string;
        };
        WorkspaceDirectoriesResponse: {
            workspaceId: string;
            directories: components["schemas"]["WorkspaceDirectoryEntry"][];
            notListed: components["schemas"]["FolderNotListed"][];
        };
        WorkspaceEntryCreateRequest: {
            path: string;
            kind: "file" | "folder";
            content?: string;
            workspaceId?: string;
        };
        WorkspaceEntryResponse: {
            kind: "file" | "folder";
            path: string;
            name: string;
            workspaceId: string;
        };
        WorkspaceSearchMatch: {
            range: {
                from: number;
                to: number;
            };
            line: number;
            preview: {
                before: string;
                inside: string;
                after: string;
            };
        };
        WorkspaceSearchFile: {
            documentId: string;
            path: string;
            name: string;
            workspaceId?: string;
            open: boolean;
            matches: components["schemas"]["WorkspaceSearchMatch"][];
        };
        WorkspaceSearchUnreadFile: {
            path: string;
            name: string;
            kind: "file" | "folder";
            cause: string;
        };
        WorkspaceSearchResponse: {
            files: components["schemas"]["WorkspaceSearchFile"][];
            notSearched: components["schemas"]["WorkspaceSearchUnreadFile"][];
            matchCount: number;
            truncated: boolean;
        };
        SearchDocumentResponse: {
            documentId: string;
            revision: components["schemas"]["DocumentRevision"];
            hits: {
                line: number;
                column: number;
                length: number;
                contextBefore: string;
                contextAfter: string;
            }[];
            truncated: boolean;
        };
        ReviewDetailResponse: {
            reviewId: string;
            state: components["schemas"]["ReviewState"];
            generation: number;
            unresolvedChunks: number;
            packetCount: number;
            comments: components["schemas"]["ReviewComment"][];
            attached: boolean;
            documentRevision?: components["schemas"]["DocumentRevision"];
        };
        ReviewDiffResponse: {
            reviewId: string;
            documentId?: string;
            patch: string;
            generation: number;
        };
        ReviewChunksResponse: {
            reviewId: string;
            documentId?: string;
            generation: number;
            workingSha256?: string;
            chunks: components["schemas"]["OutstandingChunk"][];
        };
        ReviewPacketsResponse: {
            reviewId: string;
            documentId?: string;
            packets: components["schemas"]["ProposalPacket"][];
        };
        ReapplyReviewRequest: {
            expectedReviewGeneration: number;
        };
        ReapplyReviewResponse: {
            reviewId: string;
            documentId: string;
            reviewGeneration: number;
            unresolvedChunks: number;
            withdrawnChunkIds: string[];
            state: components["schemas"]["ReviewState"];
        };
        DiscardReviewResponse: {
            reviewId: string;
            documentId: string;
        };
        RetractProposalResponse: {
            retracted: true;
            packetId: string;
            reviewId: string;
            documentId: string;
            reviewGeneration: number;
            unresolvedChunks: number;
            documentRevision: components["schemas"]["DocumentRevision"];
        };
        OutstandingChunk: {
            chunkId: string;
            referenceText: string;
            workingText: string;
            workingSpans: {
                from: number;
                to: number;
            }[];
            packetIds: string[];
            descriptions: string[];
            comment?: string;
            patch: string;
        };
        ReviewMutationPrecondition: {
            expectedReviewGeneration: number;
            expectedWorkingSha256: string;
        };
        AddReviewCommentRequest: {
            expectedReviewGeneration: number;
            text: string;
        };
        ReviewCommentResponse: {
            reviewId: string;
            documentId: string;
            reviewGeneration: number;
            comment: components["schemas"]["ReviewComment"];
        };
        ProposalPacket: {
            packetId: string;
            reviewId: string;
            clientRequestId: string;
            description?: string;
            appliedAt: string;
            patchFormat: string;
            patch: string;
            applicationGeneration: number;
        };
        HelpResponse: {
            help: string;
        };
        PingResponse: {
            protocolVersion: string;
            instanceId: string;
            pid: number;
        };
        CapabilitiesResponse: {
            protocolVersion: string;
            supportedPatchFormats: "unified-diff"[];
            reviewSupport: true;
            retractionSupport: true;
            maxRequestSize: number;
            applicationVersion: string;
            instanceId: string;
        };
        DocumentListResponse: {
            documents: components["schemas"]["DocumentSummary"][];
        };
        ReviewListEntry: components["schemas"]["ReviewSummary"] & {
            documentId?: string;
            documentPath: string;
            attached: boolean;
        };
        ReviewListResponse: {
            reviews: components["schemas"]["ReviewListEntry"][];
        };
        AnnotationTarget: {
            state: "range" | "point" | "orphaned";
            quotedText: string;
            from?: number;
            to?: number;
            at?: number;
            line?: number;
            column?: number;
            endLine?: number;
            endColumn?: number;
            reason?: "target-deleted" | "external-drift" | "unmapped-document-change";
        };
        AnnotationMessage: {
            messageId: string;
            author: "owner" | "agent";
            text: string;
            createdAt: string;
            clientRequestId?: string;
        };
        AnnotationProposalAction: {
            actionId: string;
            packetId: string;
            reviewId: string;
            linkedAt: string;
            terminalOutcome?: "accepted" | "rejected" | "mixed" | "withdrawn" | "cleared";
        };
        AnnotationAgentStatus: {
            state: "pending";
        } | {
            state: "acted";
            messageId: string;
            actedAt: string;
        };
        AnnotationResponse: {
            annotationId: string;
            documentId: string;
            target: components["schemas"]["AnnotationTarget"];
            state: "open" | "resolved";
            agentStatus: components["schemas"]["AnnotationAgentStatus"];
            messages: components["schemas"]["AnnotationMessage"][];
            proposalActions: components["schemas"]["AnnotationProposalAction"][];
            annotationGeneration: number;
            createdAt: string;
            updatedAt: string;
            resolvedAt?: string;
        };
        AnnotationListResponse: {
            annotations: components["schemas"]["AnnotationResponse"][];
        };
        AddAnnotationMessageRequest: {
            text: string;
            clientRequestId: string;
            markActed: boolean;
            expectedAnnotationGeneration: number;
        };
        AddAnnotationMessageResponse: {
            annotationId: string;
            documentId: string;
            message: components["schemas"]["AnnotationMessage"];
            agentStatus: components["schemas"]["AnnotationAgentStatus"];
            annotationGeneration: number;
        };
        ReviewSubmissionRequest: {
            document: {
                uri: string;
            };
            baseline?: {
                sha256: string;
            };
            clientRequestId: string;
            claims?: components["schemas"]["ProposalClaim"][];
            patch?: string;
            description?: string;
        } & ({
            claims: components["schemas"]["ProposalClaim"][];
        } | {
            patch: string;
            description: string;
        });
        ReviewSubmissionResponse: {
            packetId: string;
            packetIds: string[];
            reviewId: string;
            documentId: string;
            documentRevision: components["schemas"]["DocumentRevision"];
            reviewGeneration: number;
            unresolvedChunks: number;
            state: components["schemas"]["ReviewState"];
        };
        CitationDatabaseSummary: {
            path: string;
            type: "csl" | "bibtex" | "biblatex";
        };
        CitationItem: {
            id: string;
            type: string;
        } & {
            [key: string]: unknown;
        };
        CiteItemInput: {
            id: string;
            locator?: string;
            label?: string;
            prefix?: string;
            suffix?: string;
        };
        RenderCitationRequest: {
            database: string;
            citations: components["schemas"]["CiteItemInput"][];
            composite: boolean;
        };
        RenderBibliographyRequest: {
            database: string;
            citekeys: string[];
        };
        RenderCitationsRequest: {
            mode: "citation" | "bibliography";
            database: string;
            citations?: components["schemas"]["CiteItemInput"][];
            composite: boolean;
            citekeys?: string[];
        };
        CitationDatabaseNotLoaded: {
            path: string;
            cause: string;
        };
        CitationDatabasesResponse: {
            databases: components["schemas"]["CitationDatabaseSummary"][];
            notLoaded: components["schemas"]["CitationDatabaseNotLoaded"][];
        };
        CitationItemsResponse: {
            items: components["schemas"]["CitationItem"][];
            count: number;
        };
        RenderCitationResponse: {
            rendered: string;
        };
        RenderBibliographyResponse: {
            options?: {
                [key: string]: unknown;
            };
            entries: string[];
        };
        MacroMathJaxDefinition: {
            replacement: string;
            argumentCount: number;
            optionalDefault?: string;
        };
        MacroDeclaration: {
            sourcePath: string;
            line: number;
            declaration: string;
            context: string;
        };
        MacroEntry: {
            name: string;
            declarations: components["schemas"]["MacroDeclaration"][];
            mathjax?: components["schemas"]["MacroMathJaxDefinition"];
        };
        MacroSourceNotRead: {
            path: string;
            cause: string;
        };
        MacroInventoryResponse: {
            root: string;
            count: number;
            macros: components["schemas"]["MacroEntry"][];
            notRead: components["schemas"]["MacroSourceNotRead"][];
        };
        SkillTreeEntry: {
            path: string;
            kind: "directory" | "markdown";
            size: number;
            modifiedAt: string;
        };
        SkillNotRead: {
            path: string;
            cause: string;
        };
        SkillsListResponse: {
            root: string;
            count: number;
            entries: components["schemas"]["SkillTreeEntry"][];
            notListed: components["schemas"]["SkillNotRead"][];
        };
        SkillFileResponse: {
            root: string;
            path: string;
            size: number;
            modifiedAt: string;
            sha256: string;
            content: string;
        };
        FigureEntry: {
            path: string;
            kind: "file" | "directory" | "symlink";
            size: number;
            modifiedAt: string;
        };
        FigureNotRead: {
            path: string;
            cause: string;
        };
        FigureListResponse: {
            root: string;
            count: number;
            entries: components["schemas"]["FigureEntry"][];
            notListed: components["schemas"]["FigureNotRead"][];
        };
        FigureFileResponse: {
            path: string;
            size: number;
            modifiedAt: string;
            sha256: string;
            encoding: "utf8" | "base64";
            content: string;
        };
        FigureWriteRequest: {
            content: string;
            encoding: "utf8" | "base64";
        };
        FigureCreateRequest: {
            path: string;
            content: string;
        };
        FigureSaveRequest: {
            path: string;
            content: string;
            action: "create" | "write";
            encoding: "utf8" | "base64";
        };
        FigureSearchHit: {
            path: string;
            matchType: "path" | "content";
            line?: number;
            excerpt: string;
        };
        FigureSearchResponse: {
            root: string;
            query: string;
            hits: components["schemas"]["FigureSearchHit"][];
            truncated: boolean;
            notSearched: components["schemas"]["FigureNotRead"][];
        };
        LintSeverityCounts: {
            error: number;
            warning: number;
            info: number;
            hint: number;
        };
        LintDiagnostic: {
            from: number;
            to: number;
            line: number;
            column: number;
            endLine: number;
            endColumn: number;
            severity: "error" | "warning" | "info" | "hint";
            message: string;
            source: string;
            rule?: string;
            suggestions?: {
                title: string;
                replacement: string;
            }[];
            fix?: {
                title: string;
                replacement: string;
            };
            data?: {
                [key: string]: unknown;
            };
        };
        DocumentLintResult: {
            documentId: string;
            path: string;
            name: string;
            open: boolean;
            focused: boolean;
            revision: components["schemas"]["DocumentRevision"];
            current: boolean;
            lintedAt: string;
            diagnostics: components["schemas"]["LintDiagnostic"][];
            counts: components["schemas"]["LintSeverityCounts"];
        };
        LintResponse: {
            scope: "focused" | "open" | "document" | "workspace" | "all";
            documents: components["schemas"]["DocumentLintResult"][];
            documentCount: number;
            pending: {
                documentId: string;
                path: string;
                name: string;
            }[];
            failed: {
                documentId: string;
                path: string;
                name: string;
                kind: "flowmark-absent" | "flowmark-error" | "flowmark-timeout" | "flowmark-invalid-output" | "lint-error" | "unreadable";
                cause: string;
                failedAt: string;
            }[];
            queueStopped?: string;
            diagnosticCount: number;
            counts: components["schemas"]["LintSeverityCounts"];
        };
        ZoteroCreator: {
            creatorType: string;
            firstName?: string;
            lastName?: string;
            name?: string;
        };
        ZoteroSearchItem: {
            itemKey: string;
            itemType: string;
            citationKey: string;
            title?: string;
            creators: components["schemas"]["ZoteroCreator"][];
            date?: string;
            DOI?: string;
            url?: string;
            tags: string[];
            citable: boolean;
        };
        ZoteroSearchResponse: {
            items: components["schemas"]["ZoteroSearchItem"][];
        };
        ZoteroExtractionsResponse: {
            itemKey: string;
            extractions: {
                attachmentKey: string;
                title: string;
                content: string;
            }[];
        };
        ZoteroAddedItem: {
            itemKey: string;
            citationKey: string;
            citable: boolean;
        };
        ZoteroIdentifierImportRequest: {
            identifier: string;
            collectionKeys?: string[];
        };
        ZoteroIdentifierImportResponse: {
            items: components["schemas"]["ZoteroAddedItem"][];
        };
        ZoteroFallbackMetadata: {
            title: string;
            creators: {
                firstName?: string;
                lastName: string;
            }[];
            year: string;
        };
        ZoteroUrlImportRequest: {
            url: string;
            collectionKeys?: string[];
            fallbackMetadata?: components["schemas"]["ZoteroFallbackMetadata"];
        };
        ZoteroUrlImportResponse: {
            item: components["schemas"]["ZoteroAddedItem"];
            existing: boolean;
            method: "web_translator" | "page_metadata" | "identifier" | "published_bibtex" | "external_service" | "pdf_recognition" | "caller_metadata";
            finalUrl: string;
            attachmentFailures: {
                title: string;
                url: string;
                error: string;
            }[];
        };
        ZoteroSourceRemediation: {
            message: string;
            alternativeSources: {
                name: string;
                example: string;
            }[];
        };
    };
    responses: {
        InvalidRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AgentErrorResponse"];
            };
        };
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AgentErrorResponse"];
            };
        };
        RequestBodyTimeout: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AgentErrorResponse"];
            };
        };
        RequestTooLarge: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AgentErrorResponse"];
            };
        };
        UnreadableState: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AgentErrorResponse"];
            };
        };
        InternalError: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["AgentErrorResponse"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getHelp: {
        parameters: {
            query?: {
                resource?: "help" | "skills";
                format?: "markdown" | "json";
                action?: "list" | "read";
                path?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/markdown": string;
                    "text/plain": string;
                    "application/json": components["schemas"]["HelpResponse"] | components["schemas"]["SkillsListResponse"] | components["schemas"]["SkillFileResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    ping: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PingResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    getCapabilities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CapabilitiesResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    getContext: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EditorContext"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    listViews: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ViewsResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    searchWorkspace: {
        parameters: {
            query: {
                text: string;
                matchCase?: boolean;
                wholeWord?: boolean;
                regex?: boolean;
                include?: string;
                exclude?: string;
                maxMatches?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkspaceSearchResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            500: components["responses"]["InternalError"];
        };
    };
    listWorkspaces: {
        parameters: {
            query?: {
                workspaceId?: string;
                include?: "summary" | "documents" | "directories" | "files";
                query?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkspacesResponse"] | components["schemas"]["WorkspaceDocumentsResponse"] | components["schemas"]["WorkspaceDirectoriesResponse"] | components["schemas"]["WorkspaceFilesResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    createWorkspaceEntry: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkspaceEntryCreateRequest"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkspaceEntryResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    listDocuments: {
        parameters: {
            query?: {
                state?: "open";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentListResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    getDocument: {
        parameters: {
            query?: {
                includeContent?: boolean;
                side?: "working" | "reference";
                startLine?: number;
                endLine?: number;
            };
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    ETag?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentSummary"] | components["schemas"]["ReadDocumentResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    searchDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    literal: string;
                    context?: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchDocumentResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            500: components["responses"]["InternalError"];
        };
    };
    submitProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitProposalRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    ETag?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmitProposalResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            412: {
                headers: {
                    ETag?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    submitReview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviewSubmissionRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewSubmissionResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            500: components["responses"]["InternalError"];
        };
    };
    listAnnotations: {
        parameters: {
            query?: {
                documentId?: string;
                state?: "open" | "resolved";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnotationListResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    getAnnotation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                annotationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnotationResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    addAnnotationMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                annotationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddAnnotationMessageRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AddAnnotationMessageResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    listReviews: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewListResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    getReview: {
        parameters: {
            query?: {
                view?: "detail" | "diff" | "chunks" | "packets";
            };
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewDetailResponse"] | components["schemas"]["ReviewDiffResponse"] | components["schemas"]["ReviewChunksResponse"] | components["schemas"]["ReviewPacketsResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    addReviewComment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddReviewCommentRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewCommentResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    reapplyReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReapplyReviewRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReapplyReviewResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    discardReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReapplyReviewRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiscardReviewResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    retractProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                packetId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviewMutationPrecondition"];
            };
        };
        responses: {
            200: {
                headers: {
                    ETag?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RetractProposalResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    waitForReviewEvents: {
        parameters: {
            query?: {
                afterGeneration?: number;
                waitSeconds?: number;
                wait?: number;
            };
            header?: never;
            path: {
                reviewId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewEventsResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
        };
    };
    queryCitations: {
        parameters: {
            query?: {
                target?: "items" | "databases";
                database?: string;
                citeKey?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CitationItemsResponse"] | components["schemas"]["CitationDatabasesResponse"] | components["schemas"]["CitationItem"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    renderCitations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RenderCitationsRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RenderCitationResponse"] | components["schemas"]["RenderBibliographyResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    listMacros: {
        parameters: {
            query?: {
                query?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MacroInventoryResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            413: components["responses"]["RequestTooLarge"];
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    queryFigures: {
        parameters: {
            query?: {
                action?: "list" | "search" | "read";
                query?: string;
                path?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FigureListResponse"] | components["schemas"]["FigureSearchResponse"] | components["schemas"]["FigureFileResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    saveFigure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FigureSaveRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FigureFileResponse"];
                };
            };
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FigureFileResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    lintDocuments: {
        parameters: {
            query?: {
                scope?: "focused" | "open" | "document" | "workspace" | "all";
                documentId?: string;
                workspaceId?: string;
                minimumSeverity?: "hint" | "info" | "warning" | "error";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LintResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: components["responses"]["UnreadableState"];
            413: components["responses"]["RequestTooLarge"];
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    searchZoteroItems: {
        parameters: {
            query: {
                q: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ZoteroSearchResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            408: components["responses"]["RequestBodyTimeout"];
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    getZoteroExtractions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ZoteroExtractionsResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    importZoteroIdentifier: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ZoteroIdentifierImportRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ZoteroIdentifierImportResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            500: components["responses"]["InternalError"];
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
    importZoteroUrl: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ZoteroUrlImportRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ZoteroUrlImportResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            408: components["responses"]["RequestBodyTimeout"];
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            413: components["responses"]["RequestTooLarge"];
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            500: components["responses"]["InternalError"];
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentErrorResponse"];
                };
            };
        };
    };
}
