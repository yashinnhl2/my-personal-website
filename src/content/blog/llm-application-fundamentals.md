---
title: 'LLM application fundamentals with LangChain'
description: 'The core building blocks of an LLM app: prompts, models, structured output, validation, and chatbots that remember.'
date: 2026-12-01
tags: ['llm', 'langchain', 'python', 'ai']
---

Notes from learning how LLM apps are put together. Most of them turn out to be the same few pieces.

## The architecture

Every LLM app has three parts:

- **User interface**: where users type input and read responses.
- **Application logic**: builds prompts, calls the model, processes the result.
- **LLM provider**: the external service that generates the response.

The interesting work lives in the middle layer.

## Why LangChain

LangChain gives you pre-built components and one interface across providers, so switching from OpenAI to Anthropic is a config change, not a rewrite.

## Prompts and models

A `PromptTemplate` is a reusable prompt with placeholders filled in at runtime:

```python
from langchain_core.prompts import PromptTemplate
from langchain.chat_models import init_chat_model

template = PromptTemplate.from_template("Summarize this: {input_text}")
prompt = template.format(input_text="your value")

model = init_chat_model("gpt-6-luna", model_provider="openai")
response = model.invoke(prompt)
print(response.text)
```

## API keys

Never hardcode keys. Put them in `.env`, add `.env` to `.gitignore`, and load them at startup. LangChain picks up variables like `OPENAI_API_KEY` on its own.

```python
from dotenv import load_dotenv

load_dotenv()
```

## Structured output with Pydantic

Real apps need data, not prose. Define the shape you want with Pydantic, including validation rules and nested models:

```python
from pydantic import BaseModel, Field


class SubItem(BaseModel):
    name: str = Field(description="Item name")
    score: float = Field(gt=0, le=10, description="Rating score")


class Result(BaseModel):
    id: str = Field(pattern=r"^[A-Z]\d{4}$")
    summary: str
    tags: list[str]
    items: list[SubItem]
```

Then hand the model to the LLM. No format instructions, no manual parsing, and you get a validated object back:

```python
structured_llm = model.with_structured_output(Result)
result = structured_llm.invoke(prompt)
print(result.summary)
```

Your models double as documentation of what your app expects.

## Validate input too

The same models guard the other direction. Validating input before it reaches the LLM keeps garbage out, protects data integrity, and saves tokens:

```python
from pydantic import ValidationError


class InputModel(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    rating: int = Field(gt=0, le=5)


try:
    validated = InputModel.model_validate_json(raw_input)
except ValidationError as e:
    print(e)
```

## Handling errors

API errors fall into three groups, each with its own fix:

| Level    | Codes         | Fix                                  |
| -------- | ------------- | ------------------------------------ |
| Code     | 400, 429, 504 | Retries, timeouts, input validation  |
| Account  | 401, 403, 429 | Key rotation, quota management       |
| Provider | 503, 529      | Fallbacks and graceful degradation   |

## Multi-turn conversations

A chatbot is a list of messages sent to the model on every turn:

- **SystemMessage**: who the assistant is. The more specific, the more consistent it behaves.
- **HumanMessage**: the user's input.
- **AIMessage**: the model's reply.

```python
from langchain_core.messages import HumanMessage, SystemMessage, AIMessage


class ChatBot:
    def __init__(self):
        self.model = init_chat_model(model="gpt-6-luna", temperature=0)
        self.messages = [SystemMessage(content="You are a helpful assistant.")]

    def get_response(self, user_message: str) -> str:
        self.messages.append(HumanMessage(content=user_message))
        response = self.model.invoke(self.messages)
        self.messages.append(AIMessage(content=response.text))
        return response.text
```

The model has no memory of its own. It only "remembers" because you resend the whole history.

## Persisting conversations

An in-memory list dies with the process. Swap it for `SQLChatMessageHistory` and conversations survive restarts, keyed by a session ID:

```python
from langchain_community.chat_message_histories import SQLChatMessageHistory


class ChatBot:
    def __init__(self, session_id: str):
        self.model = init_chat_model(model="gpt-6-luna", temperature=0)
        self.history = SQLChatMessageHistory(
            session_id=session_id, connection_string="sqlite:///conversations.db"
        )
        if not self.history.get_messages():
            self.history.add_message(SystemMessage(content="You are a helpful assistant."))

    def get_response(self, user_message: str) -> str:
        self.history.add_message(HumanMessage(content=user_message))
        response = self.model.invoke(self.history.get_messages())
        self.history.add_message(AIMessage(content=response.text))
        return response.text
```

Starting a new chat means a new session ID; loading an old one means passing its ID back in. Listing past chats is a `GROUP BY session_id` query on the `message_store` table.

## Takeaway

Prompt templates, a model interface, Pydantic on both ends, and a message history. That covers most of what an LLM app needs to get started.
