const QUESTION_TEMPLATE_HTML = `<div class="page-content" data-template-id="tutorial-question">
    <div class="page-fixed-header">
        <h3><p style="color:red;">(Tutorial)</p> Task: Evaluate Correctness</h3>
        <p>Please indicate how much you agree with the following statements about the accuracy of the system-generated answer and its explanation.</p>
    </div>

    <p><strong>During the survey, please follow these steps carefully:</strong></p>
    <ol>
        <li><strong>Start with the left panel:</strong> Study the chart thoroughly, read the question carefully, and check the provided answer.</li>
        <li><strong>Next, move to the right panel:</strong> Read the detailed explanation provided, step-by-step, to see how the answer was derived.</li>
        <li><strong>Evaluate the answer and explanation:</strong> Consider whether the provided answer and its explanation clearly match your own interpretation of the chart.</li>
        <li><strong>Answer the questions:</strong> After reviewing everything, answer two questions at the bottom of the page to indicate whether the answer is correct and how clear both the answer and the explanation are.</li>
    </ol>

    <p><strong>Note:</strong> There's a question below the box. The time elapsed from when you enter the page until you answer the questions and proceed to the next page will be recorded.</p>

    <div class="split-container" data-role="main-question-root">
        <div class="left">
            <div class="pane-header">
                <h3>Chart, Related Question, and Answer</h3>
            </div>
            <div class="pane-body">
                <div data-component="chart"
                     data-role="primary-chart"
                     data-disable-navigator="true"
                ></div>
                <p><strong>Question:</strong> <span data-field="chart-question-text"></span></p>
                <p><strong>Answer:</strong> <span data-field="chart-question-answer"></span></p>
            </div>
        </div>
        <div class="right">
            <div class="pane-header">
                <h3>Explanation of the Answer</h3>
            </div>
            <div class="pane-body">
                <div data-component="chart"
                     data-role="explanation-chart"></div>
            </div>
        </div>
    </div>
    <p></p>
    <h2 data-role="survey-heading"
        data-default-text="Please answer all of the questions below."
        data-continuation-text="(Continued) Please answer all of the questions below.">
        Please answer all of the questions below.
    </h2>
    <div class="likert-container" data-field="survey-question-container"></div>

    <p>When you are ready, click <strong>Next</strong> to continue.</p>
</div>`;

const TUTORIAL_INTRO_COPY = {
    default: {
        chart: 'Start here: carefully read the chart, the question, and the answer area.',
        explanation: 'Next, read the explanation on the right. This part helps you understand why the answer is correct.',
        survey: 'Finally, choose your answer for this question.'
    },
    tutorial1_check_answer: {
        chart: 'Begin by reviewing the chart, question, and answer so you can verify whether the answer is correct.',
        explanation: 'Use the explanation to confirm the answer before responding.',
        survey: "Answer the yes/no question about the solution's correctness."
    },
    tutorial1_rate_explanation: {
        chart: 'Refer back to the chart and answer while you consider each statement.',
        explanation: 'Evaluate how well the explanation justifies the result for every statement.',
        survey: 'Rate each statement using the provided scale.'
    }
};

const COMMON_TEMPLATE_COPY = {
    fixedHeaderTitle: '(Tutorial) Task: Evaluate Correctness',
    fixedHeaderDescription: 'Please indicate how much you agree with the following statements about the accuracy of the system-generated answer and its explanation.',
    instructionTitle: 'During the survey, please follow these steps carefully:',
    instructions: [
        'Start with the left panel: Study the chart thoroughly, read the question carefully, and check the provided answer.',
        'Next, move to the right panel: Read the detailed explanation provided, step-by-step, to see how the answer was derived.',
        'Evaluate the answer and explanation: Consider whether the provided answer and its explanation clearly match your own interpretation of the chart.',
        'Answer the questions: After reviewing everything, answer two questions at the bottom of the page to indicate whether the answer is correct and how clear both the answer and the explanation are.'
    ],
    note: "Note: There's a question below the box. The time elapsed from when you enter the page until you answer the questions and proceed to the next page will be recorded.",
    leftPanelTitle: 'Chart, Related Question, and Answer',
    rightPanelTitle: 'Explanation of the Answer',
    defaultSurveyHeading: 'Please answer all of the questions below.',
    continuationSurveyHeading: '(Continued) Please answer all of the questions below.',
    nextPrompt: 'When you are ready, click Next to continue.'
};

const SURVEY_QUESTION_SETS = [
    {
        pageKind: 'answer-correctness',
        introKeyOffset: 0,
        isContinuation: false,
        surveyQuestions: [
            {
                text: 'The provided answer is correct.',
                labels: ['Yes', 'No']
            }
        ]
    },
    {
        pageKind: 'explanation-rating',
        introKeyOffset: 1,
        isContinuation: true,
        surveyQuestions: [
            {
                text: 'The explanation clearly demonstrates how the answer is reached.',
                labels: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']
            },
            {
                text: 'This explanation made it transparent how the system found the answer.',
                labels: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']
            },
            {
                text: 'It was easy to follow the steps and verify the answer.',
                labels: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']
            },
            {
                text: 'I am confident that this explanation is trustworthy and free of errors.',
                labels: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']
            }
        ]
    }
];

const TUTORIAL_OVERVIEW_PAGE = {
    source: 'survey/pages/tutorial/tutorial_overview.html',
    title: 'Tutorial',
    subtitle: 'Tutorial Overview',
    paragraphs: [
        'This page simulates one round of the survey. Please read the content carefully and follow the instructions. Your responses on this tutorial page will not be recorded or saved.',
        "In this tutorial, you'll get familiar with what you'll see in the actual survey. The screen is divided into three main sections:"
    ],
    panelDescriptions: [
        'Left Panel: A chart, a related question about the chart, and an answer to that question. This panel is scrollable.',
        'Right Panel: A step-by-step explanation showing why the provided answer is correct. This panel is scrollable.',
        'Questions Section: A list of questions you will answer in this round. This section appears below the panels.'
    ],
    instructionTitle: 'During the survey, please follow these steps carefully:',
    instructions: [
        'Start with the left panel: Study the chart thoroughly, read the question carefully, and check the provided answer.',
        'Next, move to the right panel: Read the detailed explanation provided, step-by-step, to see how the answer was derived.',
        'Evaluate the answer and explanation: Consider whether the provided answer and its explanation clearly match your own interpretation of the chart.',
        'Answer the questions: After reviewing everything, answer two questions at the bottom of the page to indicate whether the answer is correct and how clear both the answer and the explanation are.'
    ],
    note: 'Note: There are two questions (Q1 and Q2). The time from when you enter the page until you answer Q1 will be recorded. The time spent on Q2 will not be recorded. Please answer Q1 first before proceeding to Q2.',
    closing: "On the next page, you'll see the actual survey screen. When you're ready, click Next to continue.",
    image: 'pages/tutorial/tutorial_panel.png'
};

const TUTORIAL_QUESTIONS = [
    {
        questionId: 'tutorial1',
        explanationType: 'BASELINE',
        chartSpecPath: 'data/vlSpec/ch_tutorial1.json',
        operationHtmlPath: 'data/opsSpec/op_tutorial1.html',
        chartQuestionText: 'What is the lowest case value?',
        chartQuestionAnswer: 'The lowest case value is 123.061.',
        explanationCopy: [
            "First, locate the 'cases' column. Then, scan all the values in this column. Identify the smallest value, which is 123.061."
        ],
        introKeys: ['tutorial1_check_answer', 'tutorial1_rate_explanation']
    },
    {
        questionId: 'tutorial2',
        explanationType: 'OURS',
        chartSpecPath: 'data/vlSpec/ch_tutorial2.json',
        operationSpecPath: 'data/opsSpec/op_tutorial2.json',
        chartQuestionText: 'What is the third-highest value?',
        chartQuestionAnswer: 'The third-highest value is 603 nests.',
        explanationCopy: [
            "Sort all the bars by their 'nests' count in descending order, displaying them from highest to lowest (733, 732, 603, etc.). Then, select the third bar from the left in this sorted arrangement, which shows 603 nests."
        ],
        introKeys: []
    },
    {
        questionId: 'tutorial3',
        explanationType: 'OURS',
        chartSpecPath: 'data/vlSpec/ch_tutorial3.json',
        operationSpecPath: 'data/opsSpec/op_tutorial3.json',
        chartQuestionText: 'What is the difference between 2006 and 2008?',
        chartQuestionAnswer: 'The difference between 2006 and 2008 is 2118.41.',
        explanationCopy: [
            'Highlight the research and development expenditure for the year 2006, showing 5009.7.',
            'Next, highlight the research and development expenditure for the year 2008, showing 7128.11.',
            'Finally, calculate the difference between the highlighted 2008 value and the 2006 value, which is 7128.11 minus 5009.7, resulting in 2118.41.'
        ],
        introKeys: []
    }
];

const INACTIVE_LEGACY_PAGES = [
    {
        source: 'survey/pages/tutorial/tutorial_intro.html',
        note: 'Not active in loadTutorialPages(); the descriptor is commented out in survey/main.js.',
        textInOrder: [
            'Tutorial (1/3)',
            'Welcome to the tutorial for our chart-based explanation study. This tutorial will guide you through what you will see and how to interact with each part of the survey.',
            'Once you feel comfortable, click Next to begin the practice rounds.'
        ]
    },
    {
        source: 'survey/pages/tutorial/tutorial_question.html',
        note: 'Static legacy tutorial question page; active tutorial pages are generated from tutorial_question_template.html.',
        textInOrder: [
            'Tutorial (3/3)',
            'This is a tutorial round. Please carefully read the content in both panels above and answer the questions below as if you were completing an actual survey round.',
            'Chart, Related Question, and Answer',
            'Question: Which two years since 2005 had the highest number of cases, and what were their values?',
            'Answer:1049.94',
            'Explanation of the Answer',
            "To answer the question, we need to analyze the provided dataset, which contains 'cases' and 'year' information. The question asks for the two years with the most cases from 2005 onwards and the sum of those cases.",
            'Q1: The provided answer is correct.',
            'Q2: The explanation clearly demonstrates how the answer is reached.',
            'When you are ready, click Next to continue.'
        ]
    }
];

function createEl(tagName, options = {}) {
    const el = document.createElement(tagName);
    const { className, text, html, attrs } = options;
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    if (html !== undefined) el.innerHTML = html;
    if (attrs) {
        Object.entries(attrs).forEach(([key, value]) => {
            if (value !== null && value !== undefined) {
                el.setAttribute(key, String(value));
            }
        });
    }
    return el;
}

function appendTextList(parent, items, ordered = false) {
    const list = createEl(ordered ? 'ol' : 'ul', { className: 'reference-copy-list' });
    items.forEach(item => {
        list.append(createEl('li', { text: item }));
    });
    parent.append(list);
}

function resolveIntroCopy(introKey) {
    const base = TUTORIAL_INTRO_COPY.default;
    const override = TUTORIAL_INTRO_COPY[introKey] || {};
    return {
        chart: override.chart || base.chart,
        explanation: override.explanation || base.explanation,
        survey: override.survey || base.survey
    };
}

function getRenderedTutorialPages() {
    const pages = [
        {
            type: 'overview',
            pageNumber: 1,
            source: TUTORIAL_OVERVIEW_PAGE.source,
            title: TUTORIAL_OVERVIEW_PAGE.title,
            textInOrder: [
                TUTORIAL_OVERVIEW_PAGE.title,
                TUTORIAL_OVERVIEW_PAGE.subtitle,
                ...TUTORIAL_OVERVIEW_PAGE.paragraphs,
                ...TUTORIAL_OVERVIEW_PAGE.panelDescriptions,
                TUTORIAL_OVERVIEW_PAGE.instructionTitle,
                ...TUTORIAL_OVERVIEW_PAGE.instructions,
                TUTORIAL_OVERVIEW_PAGE.note,
                TUTORIAL_OVERVIEW_PAGE.closing
            ],
            data: TUTORIAL_OVERVIEW_PAGE
        }
    ];

    TUTORIAL_QUESTIONS.forEach(question => {
        SURVEY_QUESTION_SETS.forEach(questionSet => {
            const introKey = question.introKeys[questionSet.introKeyOffset] || null;
            const heading = questionSet.isContinuation
                ? COMMON_TEMPLATE_COPY.continuationSurveyHeading
                : COMMON_TEMPLATE_COPY.defaultSurveyHeading;
            const introCopy = introKey ? resolveIntroCopy(introKey) : null;
            const surveyQuestionText = questionSet.surveyQuestions.map((item, index) => {
                const label = questionSet.surveyQuestions.length === 1 ? 'Q1' : `Q${index + 1}`;
                return `${label}: ${item.text} [${item.labels.join(' | ')}]`;
            });
            const textInOrder = [
                COMMON_TEMPLATE_COPY.fixedHeaderTitle,
                COMMON_TEMPLATE_COPY.fixedHeaderDescription,
                COMMON_TEMPLATE_COPY.instructionTitle,
                ...COMMON_TEMPLATE_COPY.instructions,
                COMMON_TEMPLATE_COPY.note,
                COMMON_TEMPLATE_COPY.leftPanelTitle,
                `Question: ${question.chartQuestionText}`,
                `Answer: ${question.chartQuestionAnswer}`,
                COMMON_TEMPLATE_COPY.rightPanelTitle,
                ...question.explanationCopy,
                heading,
                ...surveyQuestionText,
                COMMON_TEMPLATE_COPY.nextPrompt
            ];

            if (introCopy) {
                textInOrder.push(
                    `Intro overlay 1: ${introCopy.chart}`,
                    `Intro overlay 2: ${introCopy.explanation}`,
                    `Intro overlay 3: ${introCopy.survey}`
                );
            }

            pages.push({
                type: 'question',
                pageNumber: pages.length + 1,
                source: 'survey/pages/tutorial/tutorial_question_template.html',
                question,
                questionSet,
                introKey,
                introCopy,
                textInOrder
            });
        });
    });

    return pages;
}

function renderOverviewPage(page) {
    const { data } = page;
    const section = createEl('article', { className: 'reference-page' });
    section.append(createEl('div', {
        className: 'reference-page__meta',
        html: `Active page ${page.pageNumber} / source: <code>${page.source}</code>`
    }));
    section.append(createEl('h1', { text: data.title }));
    section.append(createEl('h2', { text: data.subtitle }));
    data.paragraphs.forEach(text => section.append(createEl('p', { text })));
    appendTextList(section, data.panelDescriptions);
    section.append(createEl('p', { html: `<strong>${data.instructionTitle}</strong>` }));
    appendTextList(section, data.instructions, true);
    section.append(createEl('p', { text: data.note }));
    section.append(createEl('p', { text: data.closing }));
    section.append(createEl('h3', { text: 'Text Shown In Order' }));
    appendTextList(section, page.textInOrder, true);
    return section;
}

function renderQuestionPage(page) {
    const { question, questionSet } = page;
    const section = createEl('article', { className: 'reference-page page-content' });
    const attrs = [
        `data-question-id="${question.questionId}"`,
        `data-explanation-type="${question.explanationType}"`,
        page.introKey ? `data-tutorial-intro-key="${page.introKey}"` : null,
        `page-kind="${questionSet.pageKind}"`
    ].filter(Boolean).join(' ');
    section.append(createEl('div', {
        className: 'reference-page__meta',
        html: `Active page ${page.pageNumber} / source: <code>${page.source}</code> / generated root attrs: <code>${attrs}</code>`
    }));

    const fixedHeader = createEl('div', { className: 'page-fixed-header' });
    fixedHeader.append(createEl('h3', { html: '<p style="color:red;">(Tutorial)</p> Task: Evaluate Correctness' }));
    fixedHeader.append(createEl('p', { text: COMMON_TEMPLATE_COPY.fixedHeaderDescription }));
    section.append(fixedHeader);

    section.append(createEl('p', { html: `<strong>${COMMON_TEMPLATE_COPY.instructionTitle}</strong>` }));
    appendTextList(section, COMMON_TEMPLATE_COPY.instructions, true);
    section.append(createEl('p', { text: COMMON_TEMPLATE_COPY.note }));

    const split = createEl('div', {
        className: 'split-container',
        attrs: {
            'data-role': 'main-question-root',
            'data-question-id': question.questionId,
            'data-explanation-type': question.explanationType,
            'data-tutorial-intro-key': page.introKey
        }
    });

    const left = createEl('div', { className: 'left' });
    left.append(createEl('div', { className: 'pane-header', html: `<h3>${COMMON_TEMPLATE_COPY.leftPanelTitle}</h3>` }));
    const leftBody = createEl('div', { className: 'pane-body' });
    leftBody.append(createEl('div', {
        attrs: {
            'data-component': 'chart',
            'data-role': 'primary-chart',
            'data-chart': question.questionId,
            'data-spec-path': question.chartSpecPath,
            'data-disable-navigator': 'true'
        }
    }));
    leftBody.append(createEl('p', { html: `<strong>Question:</strong> ${question.chartQuestionText}` }));
    leftBody.append(createEl('p', { html: `<strong>Answer:</strong> ${question.chartQuestionAnswer}` }));
    left.append(leftBody);

    const right = createEl('div', { className: 'right' });
    right.append(createEl('div', { className: 'pane-header', html: `<h3>${COMMON_TEMPLATE_COPY.rightPanelTitle}</h3>` }));
    const rightBody = createEl('div', { className: 'pane-body' });
    const explanationAttrs = {
        'data-component': question.explanationType === 'BASELINE' ? null : 'chart',
        'data-role': 'explanation-chart',
        'data-chart': question.explanationType === 'BASELINE' ? null : question.questionId,
        'data-spec-path': question.explanationType === 'BASELINE' ? null : question.chartSpecPath,
        'data-opspec': question.operationSpecPath || null
    };
    rightBody.append(createEl('div', { attrs: explanationAttrs }));
    question.explanationCopy.forEach(text => rightBody.append(createEl('p', { text })));
    right.append(rightBody);
    split.append(left, right);
    section.append(split);

    const heading = questionSet.isContinuation
        ? COMMON_TEMPLATE_COPY.continuationSurveyHeading
        : COMMON_TEMPLATE_COPY.defaultSurveyHeading;
    section.append(createEl('h2', { text: heading }));

    const likertContainer = createEl('div', {
        className: 'likert-container',
        attrs: { 'data-field': 'survey-question-container' }
    });
    questionSet.surveyQuestions.forEach((surveyQuestion, index) => {
        const name = `${question.questionId}_q${index + 1}`;
        const item = createEl('div', {
            attrs: {
                'data-component': 'likert',
                'data-name': name,
                'data-question': surveyQuestion.text,
                'data-labels': surveyQuestion.labels.join('|'),
                'data-required': 'true'
            }
        });
        item.append(createEl('p', { text: `Q${index + 1}: ${surveyQuestion.text}` }));
        appendTextList(item, surveyQuestion.labels);
        likertContainer.append(item);
    });
    section.append(likertContainer);

    if (page.introCopy) {
        section.append(createEl('h3', { text: 'Intro.js Overlay Text' }));
        appendTextList(section, [
            `1. ${page.introCopy.chart}`,
            `2. ${page.introCopy.explanation}`,
            `3. ${page.introCopy.survey}`
        ], true);
    }

    section.append(createEl('p', { text: COMMON_TEMPLATE_COPY.nextPrompt }));
    section.append(createEl('h3', { text: 'Text Shown In Order' }));
    appendTextList(section, page.textInOrder, true);
    return section;
}

function renderInactiveLegacyPages(root) {
    const section = createEl('section', { className: 'reference-page' });
    section.append(createEl('h2', { text: 'Inactive Legacy Tutorial Files' }));
    section.append(createEl('p', { text: 'These files exist in the repository but are not part of the current loadTutorialPages() sequence.' }));

    INACTIVE_LEGACY_PAGES.forEach(page => {
        const block = createEl('section');
        block.append(createEl('h3', { text: page.source }));
        block.append(createEl('p', { text: page.note }));
        appendTextList(block, page.textInOrder, true);
        section.append(block);
    });

    root.append(section);
}

function renderMainTutorialReference() {
    const root = document.querySelector('#tutorial-reference');
    if (!root) return;

    const pages = getRenderedTutorialPages();
    pages.forEach(page => {
        root.append(page.type === 'overview' ? renderOverviewPage(page) : renderQuestionPage(page));
    });

    renderInactiveLegacyPages(root);

    const templateSource = document.querySelector('#question-template-source');
    if (templateSource) {
        templateSource.textContent = QUESTION_TEMPLATE_HTML;
    }
}

renderMainTutorialReference();
