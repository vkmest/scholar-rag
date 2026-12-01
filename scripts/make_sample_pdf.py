"""Generates public/samples/rag-lecture-notes.pdf, the demo document.

The text is original and written for this project (no copyrighted material),
one section per page so the evaluation benchmark can reference exact pages.

    pip install reportlab
    python scripts/make_sample_pdf.py
"""

from pathlib import Path

from reportlab.lib.enums import TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

OUT = Path(__file__).resolve().parent.parent / "public" / "samples" / "rag-lecture-notes.pdf"

styles = getSampleStyleSheet()
body = ParagraphStyle("body", parent=styles["BodyText"], fontSize=10.5, leading=15, alignment=TA_JUSTIFY, spaceAfter=7)
h1 = ParagraphStyle("h1", parent=styles["Heading1"], fontSize=20, spaceAfter=4)
h2 = ParagraphStyle("h2", parent=styles["Heading2"], fontSize=14, spaceBefore=6, spaceAfter=8)
sub = ParagraphStyle("sub", parent=styles["Italic"], fontSize=10, textColor="#555555", spaceAfter=14)
formula = ParagraphStyle("formula", parent=body, alignment=1, fontName="Courier", fontSize=10, spaceBefore=4, spaceAfter=10)

SECTIONS: list[tuple[str, list[str]]] = [
    (
        "1. Why retrieval-augmented generation?",
        [
            "Large language models (LLMs) store what they learned during training in their parameters. This "
            "<b>parametric knowledge</b> has three practical limitations. First, it is frozen at a <b>knowledge "
            "cutoff</b>: events and documents created after training are unknown to the model. Second, the model "
            "has never seen private material such as a course's lecture notes, a company's internal wiki or a "
            "student's own papers. Third, when the model lacks knowledge it may still produce a fluent but "
            "incorrect answer, a failure mode usually called <b>hallucination</b>.",
            "<b>Retrieval-augmented generation (RAG)</b> addresses these problems by retrieving relevant passages "
            "from an external document collection at question time and placing them in the prompt. The model is "
            "then asked to answer using those passages. The approach was popularised by Lewis et al. in 2020, who "
            "combined a neural retriever with a sequence-to-sequence generator for knowledge-intensive tasks.",
            "RAG has three main advantages over fine-tuning a model on the documents. The knowledge base can be "
            "updated simply by adding or removing documents, without retraining. Answers can cite the passages "
            "they were based on, so users can verify them. And the approach is cheap: only the documents need to "
            "be indexed, which takes seconds to minutes instead of hours of GPU training.",
            "A RAG system has two phases. In the offline <b>ingestion</b> phase, documents are split into chunks, "
            "each chunk is converted into a vector by an embedding model, and the vectors are stored in an index. "
            "In the online <b>query</b> phase, the question is embedded, the most similar chunks are retrieved, and "
            "an LLM generates an answer conditioned on them.",
        ],
    ),
    (
        "2. Document ingestion and chunking",
        [
            "Before anything can be retrieved, text has to be extracted from the source files. For PDFs this means "
            "reading the text layer page by page. Scanned PDFs have no text layer and require optical character "
            "recognition (OCR) first. Extraction often introduces noise such as page numbers, running headers and "
            "words hyphenated across line breaks, which should be cleaned up.",
            "Documents are then split into <b>chunks</b>. Chunk size is a trade-off. If chunks are too small, a "
            "single chunk lacks the context needed to answer a question, and related sentences end up in different "
            "chunks. If chunks are too large, the embedding becomes an average of several topics and matches "
            "queries less precisely, and fewer chunks fit into the LLM's context window. In practice, chunks of "
            "roughly 500 to 1000 characters (about 100 to 250 tokens) work well for lecture notes and papers.",
            "Consecutive chunks usually <b>overlap</b> by about 10 to 20 percent. Without overlap, a sentence that "
            "falls on a chunk boundary is cut in half and neither chunk contains the complete statement. Splitting "
            "on sentence boundaries instead of a fixed number of characters further reduces this problem.",
            "Each chunk should keep <b>metadata</b> about where it came from, at least the document name and the "
            "page number. This metadata is what makes precise citations such as \"page 4 of the lecture notes\" "
            "possible, and it allows users to open the original page to check the answer.",
        ],
    ),
    (
        "3. Embeddings and vector search",
        [
            "An <b>embedding model</b> maps a piece of text to a dense vector, typically with several hundred to a "
            "few thousand dimensions. The model is trained so that texts with similar meaning are mapped to nearby "
            "vectors, even when they use different words: \"car\" and \"automobile\" end up close together.",
            "The similarity of two embeddings is usually measured with <b>cosine similarity</b>, the cosine of the "
            "angle between the vectors:",
            "cos(a, b) = (a &middot; b) / (|a| &middot; |b|)",
            "The value ranges from -1 to 1, where 1 means the vectors point in the same direction. If all vectors "
            "are normalised to length 1, cosine similarity is equal to the dot product, which is cheaper to "
            "compute. Many embedding models distinguish between <b>queries</b> and <b>documents</b> (asymmetric "
            "retrieval), because a short question and the long passage that answers it look quite different.",
            "For a few thousand chunks, comparing the query vector with every chunk vector (brute-force or exact "
            "search) takes only milliseconds. For millions of vectors this becomes too slow, and <b>approximate "
            "nearest neighbour (ANN)</b> indexes such as HNSW are used instead. They trade a small loss in recall "
            "for search times that grow roughly logarithmically with the collection size.",
        ],
    ),
    (
        "4. Keyword search and hybrid retrieval",
        [
            "Embeddings capture meaning but can miss exact terms: rare names, abbreviations, formula symbols or "
            "product codes. Classic <b>keyword search</b> handles these well. The most widely used ranking "
            "function is <b>BM25</b>, which scores a document for each query term by combining the term frequency "
            "in the document with the inverse document frequency (IDF) of the term in the collection.",
            "BM25 has two parameters. The parameter <b>k1</b>, usually between 1.2 and 2.0, controls term-frequency "
            "saturation: the tenth occurrence of a word adds much less to the score than the first. The parameter "
            "<b>b</b>, usually 0.75, controls document length normalisation, so that long documents are not "
            "favoured just because they contain more words.",
            "<b>Hybrid retrieval</b> runs vector search and keyword search and merges the two rankings. Because "
            "cosine similarities and BM25 scores are on different scales, they cannot simply be added. "
            "<b>Reciprocal Rank Fusion (RRF)</b> avoids this problem by using only the rank of each document in each "
            "list:",
            "RRF(d) = sum over lists of 1 / (k + rank(d))",
            "The constant k is commonly set to 60. Documents that appear near the top of several lists receive the "
            "highest fused score. A related technique is <b>query rewriting</b>: the user's question is corrected "
            "and expanded into several alternative search queries, each of which is searched, and all resulting "
            "rankings are fused.",
        ],
    ),
    (
        "5. Generation and grounding",
        [
            "The retrieved chunks are inserted into the prompt together with the question. A good prompt numbers "
            "the sources, instructs the model to use only the provided sources, and asks it to cite the source "
            "number after each claim. Numbered citations are easy to parse and can be turned into links to the "
            "original passages in the user interface.",
            "The prompt should also tell the model what to do when the sources do not contain the answer: it "
            "should say so instead of guessing. This instruction is one of the most effective defences against "
            "hallucination in RAG systems. A low sampling temperature, for example 0.2, further reduces creative "
            "but unsupported statements.",
            "For conversational use, follow-up questions such as \"what about its variance?\" must be rewritten "
            "into a <b>standalone question</b> before retrieval, because the word \"its\" alone retrieves nothing "
            "useful. The rewriting step receives the recent chat history and resolves such references.",
            "Finally, answers are usually <b>streamed</b> token by token to the user interface. Streaming does not "
            "make generation faster, but it greatly reduces the perceived waiting time, because the first words "
            "appear after a fraction of a second.",
        ],
    ),
    (
        "6. Evaluating a RAG system",
        [
            "A RAG system should be evaluated with a <b>benchmark</b>: a set of questions with reference answers "
            "and the pages where the answers can be found. Retrieval and generation are evaluated separately, "
            "because a wrong answer can be caused by either component.",
            "Common retrieval metrics are computed over the top k retrieved chunks. <b>Precision@k</b> is the "
            "fraction of the k retrieved chunks that are relevant. <b>Recall@k</b> is the fraction of all relevant "
            "pages that appear among the top k results. <b>Hit rate@k</b> is the share of questions for which at "
            "least one relevant chunk is retrieved. <b>Mean Reciprocal Rank (MRR)</b> averages 1/rank of the first "
            "relevant result over all questions, so it rewards systems that put a relevant chunk at the very top.",
            "Generated answers can be compared with the reference answers using <b>semantic similarity</b> between "
            "their embeddings, or judged by another LLM for <b>faithfulness</b> (is every claim supported by the "
            "sources?) and <b>answer relevance</b> (does it address the question?). This approach is known as "
            "LLM-as-a-judge.",
            "Latency matters as well. It is usually reported as the median (p50) and the 95th percentile (p95) of "
            "the end-to-end response time, and split into retrieval time and generation time, since generation "
            "typically dominates.",
        ],
    ),
]


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillGray(0.45)
    canvas.drawString(2 * cm, 1.2 * cm, "Retrieval-Augmented Generation: Lecture Notes")
    canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Page {doc.page}")
    canvas.restoreState()


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(OUT),
        pagesize=A4,
        leftMargin=2.2 * cm,
        rightMargin=2.2 * cm,
        topMargin=2 * cm,
        bottomMargin=2 * cm,
        title="Retrieval-Augmented Generation: Lecture Notes",
        author="ScholarRAG sample document",
    )
    story = [
        Paragraph("Retrieval-Augmented Generation", h1),
        Paragraph("Lecture notes: from PDFs to grounded, cited answers", sub),
    ]
    for i, (title, paragraphs) in enumerate(SECTIONS):
        if i > 0:
            story.append(PageBreak())
        story.append(Paragraph(title, h2))
        for p in paragraphs:
            style = formula if p.startswith(("cos(a, b)", "RRF(d)")) else body
            story.append(Paragraph(p, style))
        story.append(Spacer(1, 6))
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
